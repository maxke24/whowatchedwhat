"""Runtime configuration, read from environment variables (and an optional .env file)."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _load_dotenv(path: str = '.env') -> None:
    """Minimal .env loader so local runs need no extra dependency.
    Real environment variables always win over the file."""
    p = Path(path)
    if not p.is_file():
        return
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, _, value = line.partition('=')
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key.strip(), value)


def _parse_path_map(raw: str) -> list[tuple[str, str]]:
    """'/media=/mnt/media,/tv=/mnt/tv' -> [('/media', '/mnt/media'), ...]"""
    pairs = []
    for chunk in raw.split(','):
        if '=' not in chunk:
            continue
        src, _, dst = chunk.partition('=')
        src, dst = src.strip().rstrip('/'), dst.strip().rstrip('/')
        if src and dst:
            pairs.append((src, dst))
    # longest prefix first so nested mappings resolve correctly
    return sorted(pairs, key=lambda p: len(p[0]), reverse=True)


def _bool(raw: str | None) -> bool:
    return (raw or '').strip().lower() in ('1', 'true', 'yes', 'on')


@dataclass
class Config:
    jellyfin_url: str = ''
    api_key: str = ''
    public_url: str = ''            # URL browsers use for "Open in Jellyfin" links
    cache_seconds: int = 300
    path_map: list[tuple[str, str]] = field(default_factory=list)
    image_cache_dir: str = ''
    hide_users: set[str] = field(default_factory=set)
    username: str = ''              # optional HTTP basic auth
    password: str = ''
    demo: bool = False
    host: str = '0.0.0.0'
    port: int = 8090

    @property
    def sizes_enabled(self) -> bool:
        return bool(self.path_map)

    @classmethod
    def from_env(cls, dotenv: bool = True) -> 'Config':
        if dotenv:
            _load_dotenv(os.environ.get('WW_ENV_FILE', '.env'))
        env = os.environ.get
        url = env('JELLYFIN_URL', '').rstrip('/')
        return cls(
            jellyfin_url=url,
            api_key=env('JELLYFIN_API_KEY', ''),
            public_url=(env('JELLYFIN_PUBLIC_URL') or url).rstrip('/'),
            cache_seconds=int(env('WW_CACHE_SECONDS', '300')),
            path_map=_parse_path_map(env('WW_PATH_MAP', '')),
            image_cache_dir=env('WW_IMAGE_CACHE_DIR', '') or os.path.join(
                os.environ.get('XDG_CACHE_HOME', os.path.expanduser('~/.cache')), 'whowatched', 'img'),
            hide_users={u.strip().lower() for u in env('WW_HIDE_USERS', '').split(',') if u.strip()},
            username=env('WW_USERNAME', ''),
            password=env('WW_PASSWORD', ''),
            demo=_bool(env('WW_DEMO')),
            host=env('WW_HOST', '0.0.0.0'),
            port=int(env('WW_PORT', '8090')),
        )

    def validate(self) -> list[str]:
        if self.demo:
            return []
        problems = []
        if not self.jellyfin_url:
            problems.append('JELLYFIN_URL is not set (e.g. http://jellyfin:8096)')
        if not self.api_key:
            problems.append('JELLYFIN_API_KEY is not set (Jellyfin Dashboard → API Keys)')
        if bool(self.username) != bool(self.password):
            problems.append('Set both WW_USERNAME and WW_PASSWORD, or neither')
        return problems
