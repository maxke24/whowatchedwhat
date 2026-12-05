"""Builds the viewing report the UI renders: library + per-user watch state + play history."""
from __future__ import annotations

import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from .config import Config
from .jellyfin import JellyfinError

EP_NAME_RE = re.compile(r'^(?P<series>.*) - s(?P<s>\d+)e(?P<e>\d+) - (?P<title>.*)$', re.I)
HISTORY_SQL = (
    'SELECT DateCreated, UserId, ItemId, ItemType, ItemName, ClientName, DeviceName, '
    'PlaybackMethod, PlayDuration FROM PlaybackActivity ORDER BY DateCreated DESC LIMIT 20000')


def iso(dt: datetime) -> str:
    return dt.isoformat(timespec='seconds')


# ---------------------------------------------------------------- watch state

def watch_status(item: dict, user_data: dict) -> dict:
    """Collapse Jellyfin's UserData into watched / partial / none."""
    last = user_data.get('LastPlayedDate')
    if item.get('Type') == 'Series':
        total = item.get('RecursiveItemCount') or 0
        unplayed = user_data.get('UnplayedItemCount')
        seen = max(total - unplayed, 0) if unplayed is not None else 0
        if user_data.get('Played') or (total and unplayed == 0):
            status = 'watched'
        elif seen > 0:
            status = 'partial'
        else:
            status = 'none'
        return {'status': status, 'seen': seen, 'total': total, 'last': last}
    if user_data.get('Played'):
        status = 'watched'
    elif user_data.get('PlaybackPositionTicks') or user_data.get('PlayedPercentage'):
        status = 'partial'
    else:
        status = 'none'
    return {'status': status, 'percent': round(user_data.get('PlayedPercentage') or 0),
            'plays': user_data.get('PlayCount', 0), 'last': last}


def user_watch_map(client, user_id: str) -> dict[str, dict]:
    items = client.user_library(user_id)
    # Series carry no LastPlayedDate of their own: use the newest played episode.
    series_last: dict[str, str] = {}
    for ep in client.user_played_episodes(user_id):
        last = (ep.get('UserData') or {}).get('LastPlayedDate')
        sid = ep.get('SeriesId')
        if sid and last and last > series_last.get(sid, ''):
            series_last[sid] = last
    out = {}
    for it in items:
        ud = dict(it.get('UserData') or {})
        if it.get('Type') == 'Series' and it['Id'] in series_last:
            ud['LastPlayedDate'] = series_last[it['Id']]
        out[it['Id']] = watch_status(it, ud)
    return out


# ---------------------------------------------------------------- sizes

class SizeResolver:
    """Maps Jellyfin's media paths onto this machine and sums file sizes.
    Disabled (returns None) when no WW_PATH_MAP is configured."""

    def __init__(self, path_map: list[tuple[str, str]], ttl: int = 3600):
        self.path_map = path_map
        self.ttl = ttl
        self._cache: dict[str, tuple[float, int]] = {}

    def local_path(self, jf_path: str | None) -> str | None:
        if not jf_path:
            return None
        for src, dst in self.path_map:
            if jf_path == src or jf_path.startswith(src + '/'):
                return dst + jf_path[len(src):]
        return None

    def size(self, jf_path: str | None, is_movie: bool) -> int | None:
        path = self.local_path(jf_path)
        if not path or not os.path.exists(path):
            return None
        if is_movie and os.path.isfile(path):
            path = os.path.dirname(path)    # count subtitles/extras next to the file
        hit = self._cache.get(path)
        if hit and time.time() - hit[0] < self.ttl:
            return hit[1]
        total = 0
        for root, _dirs, files in os.walk(path):
            for name in files:
                try:
                    total += os.lstat(os.path.join(root, name)).st_size
                except OSError:
                    pass
        self._cache[path] = (time.time(), total)
        return total


# ---------------------------------------------------------------- history

def parse_history(result: dict, ep_series: dict[str, str], lib_ids: set[str],
                  names: dict[str, str]) -> list[dict]:
    """Turn Playback Reporting rows into history events linked to library titles."""
    rows = []
    for (created, uid, iid, itype, iname, client, device, method, dur) in result.get('results', []):
        try:
            # the plugin stores UTC without an offset, with 7 fractional digits
            t = datetime.fromisoformat(str(created)[:26]).replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            continue
        row = {'t': iso(t), 'user': uid, 'item': iid, 'kind': (itype or '').lower(),
               'client': client, 'device': device,
               'method': 'transcode' if (method or '').lower().startswith('transcode') else 'direct',
               'seconds': int(dur or 0), 'title': iname, 'episode': None, 'top': None}
        if itype == 'Episode':
            m = EP_NAME_RE.match(iname or '')
            if m:
                row['title'] = m['series']
                row['episode'] = f"S{int(m['s']):02d}E{int(m['e']):02d} · {m['title']}"
            # episode still in the library, else match the series by name
            row['top'] = ep_series.get(iid) or names.get((row['title'] or '').lower())
        elif iid in lib_ids:
            row['top'] = iid
        else:
            # re-imported/upgraded files get a new id: fall back to the name
            row['top'] = names.get((iname or '').lower())
        rows.append(row)
    return rows


def fetch_history(client, ep_series, lib_ids, names) -> tuple[list[dict], str | None]:
    try:
        result = client.playback_query(HISTORY_SQL)
    except JellyfinError as e:
        if e.status == 404:
            return [], 'plugin-missing'
        return [], str(e)
    return parse_history(result or {}, ep_series, lib_ids, names), None


# ---------------------------------------------------------------- report

def build_report(client, cfg: Config) -> dict:
    users = [u for u in client.users()
             if not u.get('Policy', {}).get('IsDisabled')
             and u.get('Name', '').lower() not in cfg.hide_users]
    users.sort(key=lambda u: u['Name'].lower())
    library = [it for it in client.library() if it.get('Type') in ('Movie', 'Series')]
    ep_series = {e['Id']: e.get('SeriesId') for e in client.episodes()}
    sizes = SizeResolver(cfg.path_map)
    demo_size = getattr(client, 'demo_size', None)
    sizes_on = cfg.sizes_enabled or demo_size is not None

    def size_of(it):
        if demo_size is not None:
            return demo_size(it['Id'])
        return sizes.size(it.get('Path'), it['Type'] == 'Movie') if cfg.sizes_enabled else None

    with ThreadPoolExecutor(max_workers=6) as pool:
        uids = [u['Id'] for u in users]
        per_user = dict(zip(uids, pool.map(lambda uid: user_watch_map(client, uid), uids)))
        item_sizes = list(pool.map(size_of, library))

    items = []
    for it, size in zip(library, item_sizes):
        tags = it.get('ImageTags') or {}
        backdrops = it.get('BackdropImageTags') or []
        rt = it.get('RunTimeTicks') or 0
        is_show = it['Type'] == 'Series'
        items.append({
            'id': it['Id'], 'name': it.get('Name'), 'year': it.get('ProductionYear'),
            'type': 'show' if is_show else 'movie',
            'added': it.get('DateCreated'),
            'genres': it.get('Genres') or [],
            'overview': it.get('Overview') or '',
            'rating': it.get('CommunityRating'),
            'certification': it.get('OfficialRating'),
            'runtime': round(rt / 600_000_000) if rt else None,     # minutes
            'episodes': it.get('RecursiveItemCount') if is_show else None,
            'poster': tags.get('Primary'),
            'backdrop': backdrops[0] if backdrops else None,
            'size': size,
            'watch': {uid: per_user[uid].get(it['Id'], {'status': 'none'}) for uid in per_user},
        })
    items.sort(key=lambda r: (r['name'] or '').lower())

    names: dict[str, str] = {}
    for r in items:
        names.setdefault((r['name'] or '').lower(), r['id'])
    visible = {u['Id'] for u in users}
    history, history_error = fetch_history(client, ep_series, {r['id'] for r in items}, names)
    history = [h for h in history if h['user'] in visible]

    return {
        'generated': iso(datetime.now(timezone.utc)),
        'jellyfin_url': cfg.public_url,
        'features': {'history': history_error is None, 'sizes': sizes_on, 'demo': cfg.demo},
        'history_error': history_error,
        'users': [{'id': u['Id'], 'name': u['Name'],
                   'last_active': u.get('LastActivityDate'),
                   'is_admin': bool(u.get('Policy', {}).get('IsAdministrator'))} for u in users],
        'items': items,
        'history': history,
    }


def summary(report: dict) -> dict:
    """Small, stable numbers for dashboard widgets (Homepage, Homarr, ...)."""
    n_users = len(report['users'])
    week_ago = iso(datetime.now(timezone.utc) - timedelta(days=7))
    s = {'titles': len(report['items']), 'untouched': 0, 'finished_by_all': 0,
         'finished_by_someone': 0, 'played_7d': 0, 'users': n_users,
         'watch_hours_7d': round(sum(h['seconds'] for h in report['history'] if h['t'] >= week_ago) / 3600, 1)}
    for it in report['items']:
        ws = list(it['watch'].values())
        fin = sum(w['status'] == 'watched' for w in ws)
        if all(w['status'] == 'none' for w in ws):
            s['untouched'] += 1
        if n_users and fin == n_users:
            s['finished_by_all'] += 1
        if fin:
            s['finished_by_someone'] += 1
        if any((w.get('last') or '') >= week_ago for w in ws):
            s['played_7d'] += 1
    return s


class ReportCache:
    """One report at a time; serves stale data if a refresh fails."""

    def __init__(self, client, cfg: Config):
        self.client, self.cfg = client, cfg
        self._lock = threading.Lock()
        self._data: dict | None = None
        self._time = 0.0

    def get(self, force: bool = False) -> dict:
        with self._lock:
            fresh = time.time() - self._time < self.cfg.cache_seconds
            if self._data and fresh and not force:
                return self._data
            try:
                self._data = build_report(self.client, self.cfg)
                self._time = time.time()
            except JellyfinError:
                if self._data is None:
                    raise
            return self._data
