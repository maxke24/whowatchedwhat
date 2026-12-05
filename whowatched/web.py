"""Flask app: one HTML page plus a small read-only JSON API."""
from __future__ import annotations

import hashlib
import hmac
import os
import re
from base64 import b64decode

from flask import Flask, Response, abort, jsonify, render_template, request

from . import __version__
from .config import Config
from .jellyfin import Jellyfin, JellyfinError
from .report import ReportCache, summary

ID_RE = re.compile(r'^[0-9a-f]{32}$')
TAG_RE = re.compile(r'[^0-9a-f]')


def _asset_tag(static_dir: str) -> str:
    """Short hash of the CSS/JS so browsers fetch fresh copies after every update."""
    h = hashlib.sha1(__version__.encode())
    for name in ('app.css', 'app.js'):
        try:
            with open(os.path.join(static_dir, name), 'rb') as f:
                h.update(f.read())
        except OSError:
            pass
    return h.hexdigest()[:10]


def create_app(cfg: Config | None = None, client=None) -> Flask:
    cfg = cfg or Config.from_env()
    problems = cfg.validate()
    if problems:
        raise SystemExit('whowatched: configuration error\n  - ' + '\n  - '.join(problems))
    if client is None:
        if cfg.demo:
            from .demo import DemoJellyfin
            client = DemoJellyfin()
        else:
            client = Jellyfin(cfg.jellyfin_url, cfg.api_key)

    app = Flask(__name__)
    app.config['WW'] = cfg
    cache = ReportCache(client, cfg)

    # ------------------------------------------------------------ auth + headers
    @app.before_request
    def basic_auth():
        if not cfg.username or request.path == '/healthz':
            return None
        header = request.headers.get('Authorization', '')
        if header.startswith('Basic '):
            try:
                user, _, pw = b64decode(header[6:]).decode().partition(':')
            except (ValueError, UnicodeDecodeError):
                user = pw = ''
            if hmac.compare_digest(user, cfg.username) and hmac.compare_digest(pw, cfg.password):
                return None
        return Response('Authentication required', 401,
                        {'WWW-Authenticate': 'Basic realm="Who watched what"'})

    @app.after_request
    def headers(resp):
        resp.headers.setdefault('X-Content-Type-Options', 'nosniff')
        resp.headers.setdefault('Referrer-Policy', 'same-origin')
        resp.headers.setdefault('X-Frame-Options', 'SAMEORIGIN')
        return resp

    def error(e: Exception, status: int = 502):
        return jsonify({'error': str(e)}), status

    asset_tag = _asset_tag(app.static_folder)

    # ------------------------------------------------------------ routes
    @app.get('/')
    def index():
        return render_template('index.html', version=asset_tag)

    @app.get('/api/report')
    def api_report():
        try:
            return jsonify(cache.get(force=request.args.get('refresh') == '1'))
        except JellyfinError as e:
            return error(e)

    @app.get('/api/summary')
    def api_summary():
        """Stable numbers for dashboard widgets (e.g. Homepage customapi)."""
        try:
            return jsonify(summary(cache.get()))
        except JellyfinError as e:
            return error(e)

    @app.get('/api/person/<user_id>')
    def api_person(user_id):
        """Live resume + next-up for one user."""
        if not ID_RE.match(user_id):
            abort(404)
        report = cache.get()
        if user_id not in {u['id'] for u in report['users']}:
            abort(404)      # never expose hidden users

        def card(i):
            ud = i.get('UserData') or {}
            is_ep = i.get('Type') == 'Episode'
            return {
                'id': i['Id'], 'name': i.get('Name'),
                'series': i.get('SeriesName'), 'series_id': i.get('SeriesId'),
                'episode': (f"S{i.get('ParentIndexNumber') or 0:02d}E{i.get('IndexNumber') or 0:02d}"
                            if is_ep else None),
                'poster_id': i.get('SeriesId') if is_ep else i['Id'],
                'percent': round(ud.get('PlayedPercentage') or 0),
                'last': ud.get('LastPlayedDate'),
            }
        try:
            resume = client.resume(user_id)
            nextup = client.next_up(user_id)
        except JellyfinError as e:
            return error(e)
        return jsonify({'resume': [card(i) for i in resume], 'nextup': [card(i) for i in nextup]})

    @app.get('/img/<item_id>/<kind>')
    def image(item_id, kind):
        """Image proxy so the API key never reaches the browser; disk-cached by image tag."""
        if not ID_RE.match(item_id) or kind not in ('Primary', 'Backdrop'):
            abort(404)
        try:
            width = max(80, min(int(request.args.get('w', 300)), 1600))
        except ValueError:
            width = 300
        tag = TAG_RE.sub('', request.args.get('tag', ''))[:32]
        cache_control = 'public, max-age=604800, immutable' if tag else 'public, max-age=3600'
        path = None
        if tag and cfg.image_cache_dir:
            path = os.path.join(cfg.image_cache_dir, f'{item_id}_{kind}_{width}_{tag}')
            if os.path.exists(path):
                with open(path, 'rb') as f:
                    body = f.read()
                return Response(body, mimetype=_mime(body), headers={'Cache-Control': cache_control})
        try:
            body = client.image(item_id, kind, width)
        except JellyfinError:
            abort(404)
        if path:
            try:
                os.makedirs(cfg.image_cache_dir, exist_ok=True)
                with open(path + '.tmp', 'wb') as f:
                    f.write(body)
                os.replace(path + '.tmp', path)
            except OSError:
                pass        # cache is best-effort
        return Response(body, mimetype=_mime(body), headers={'Cache-Control': cache_control})

    @app.get('/healthz')
    def healthz():
        try:
            info = client.info()
        except JellyfinError as e:
            return jsonify({'ok': False, 'error': str(e)}), 503
        return jsonify({'ok': True, 'version': __version__, 'jellyfin': info.get('Version')})

    return app


def _mime(body: bytes) -> str:
    if body[:4] == b'\x89PNG':
        return 'image/png'
    if body[:4] == b'RIFF':
        return 'image/webp'
    if body.lstrip()[:4] in (b'<svg', b'<?xm'):
        return 'image/svg+xml'
    return 'image/jpeg'
