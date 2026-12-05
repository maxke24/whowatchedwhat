"""Thin Jellyfin API client. Only the read-only calls this app needs."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

CLIENT_NAME = 'whowatched'


class JellyfinError(RuntimeError):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class Jellyfin:
    def __init__(self, url: str, api_key: str, timeout: int = 60):
        self.url = url.rstrip('/')
        self.api_key = api_key
        self.timeout = timeout

    # ------------------------------------------------------------ transport
    def _headers(self) -> dict[str, str]:
        # The Authorization header form works on Jellyfin 10.7+; newer servers
        # reject the legacy X-Emby-Token header and ?api_key= query parameter.
        return {
            'Authorization': f'MediaBrowser Client="{CLIENT_NAME}", Token="{self.api_key}"',
            'Accept': 'application/json',
        }

    def _request(self, method: str, path: str, params: dict | None = None,
                 body: Any = None, raw: bool = False, timeout: int | None = None):
        url = self.url + path
        if params:
            url += '?' + urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        headers = self._headers()
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as resp:
                payload = resp.read()
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors='replace')[:200]
            hint = ' (check JELLYFIN_API_KEY)' if e.code == 401 else ''
            raise JellyfinError(f'HTTP {e.code} from Jellyfin on {path}{hint}: {detail}', e.code) from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise JellyfinError(f'Cannot reach Jellyfin at {self.url}: {getattr(e, "reason", e)}') from None
        if raw:
            return payload
        return json.loads(payload) if payload else {}

    def get(self, path: str, **params):
        return self._request('GET', path, params=params)

    def _get_with_fallback(self, new_path: str, old_path: str, **params):
        """Jellyfin 10.9 moved /Users/{id}/... endpoints to /UserItems etc."""
        try:
            return self.get(new_path, **params)
        except JellyfinError as e:
            if e.status != 404:
                raise
            params.pop('userId', None)
            return self.get(old_path, **params)

    # ------------------------------------------------------------ calls
    def info(self) -> dict:
        return self.get('/System/Info')

    def users(self) -> list[dict]:
        return self.get('/Users')

    def library(self) -> list[dict]:
        """All movies and series, with the metadata the UI shows."""
        return self.get('/Items', IncludeItemTypes='Movie,Series', Recursive='true',
                        Fields='DateCreated,RecursiveItemCount,Genres,Overview,Path,OfficialRating',
                        EnableImageTypes='Primary,Backdrop', ImageTypeLimit=1).get('Items', [])

    def episodes(self) -> list[dict]:
        return self.get('/Items', IncludeItemTypes='Episode', Recursive='true', Fields='SeriesId',
                        EnableImages='false', EnableUserData='false').get('Items', [])

    def user_library(self, user_id: str) -> list[dict]:
        return self._get_with_fallback(
            '/Items', f'/Users/{user_id}/Items', userId=user_id,
            IncludeItemTypes='Movie,Series', Recursive='true', Fields='RecursiveItemCount',
            EnableUserData='true', EnableImages='false').get('Items', [])

    def user_played_episodes(self, user_id: str) -> list[dict]:
        return self._get_with_fallback(
            '/Items', f'/Users/{user_id}/Items', userId=user_id,
            IncludeItemTypes='Episode', Recursive='true', IsPlayed='true', Fields='SeriesId',
            EnableUserData='true', EnableImages='false').get('Items', [])

    def resume(self, user_id: str, limit: int = 12) -> list[dict]:
        return self._get_with_fallback(
            '/UserItems/Resume', f'/Users/{user_id}/Items/Resume', userId=user_id,
            Limit=limit, MediaTypes='Video').get('Items', [])

    def next_up(self, user_id: str, limit: int = 12) -> list[dict]:
        return self.get('/Shows/NextUp', userId=user_id, Limit=limit,
                        EnableResumable='false').get('Items', [])

    def playback_query(self, sql: str) -> dict:
        """Run a read query against the Playback Reporting plugin's database.
        Raises JellyfinError(status=404) when the plugin isn't installed."""
        return self._request('POST', '/user_usage_stats/submit_custom_query',
                             body={'CustomQueryString': sql, 'ReplaceUserId': False}, timeout=30)

    def image(self, item_id: str, kind: str, width: int) -> bytes:
        return self._request('GET', f'/Items/{item_id}/Images/{kind}',
                             params={'fillWidth': width, 'quality': 85}, raw=True, timeout=15)
