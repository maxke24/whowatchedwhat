"""Demo mode (WW_DEMO=1): a fake Jellyfin with invented people, titles and history.

Implements the same methods as jellyfin.Jellyfin so the rest of the app is unchanged.
Everything is generated from a fixed seed, relative to "now", so it always looks current.
"""
from __future__ import annotations

import hashlib
import random
from datetime import datetime, timedelta, timezone
from html import escape

from .jellyfin import JellyfinError

USERS = ['Alex', 'Billie', 'Charlie', 'Dana', 'Eli', 'Frankie']
GENRES = ['Drama', 'Comedy', 'Science Fiction', 'Thriller', 'Documentary', 'Animation',
          'Adventure', 'Mystery', 'Romance', 'Horror', 'Fantasy', 'Reality']
MOVIES = [
    'The Lighthouse Keeper', 'Paper Moons', 'Northbound', 'A Quiet Static', 'Glass Harbor',
    'The Long Weekend', 'Signal Lost', 'Orchard Road', 'Midnight Ferry', 'Copper Sky',
    'The Cartographer', 'Small Hours', 'Driftwood', 'Electric Meadow', 'Last Train Home',
    'Seven Lanterns', 'Velvet Underground Garage', 'The Fifth Season', 'Low Tide', 'Paperweight',
]
SHOWS = [
    ('Station Eleven West', 3, 8), ('The Night Kitchen', 2, 10), ('Grid Runners', 4, 6),
    ('Allotment Wars', 5, 8), ('Deep Field', 1, 9), ('Neighbours of Nowhere', 2, 12),
    ('The Archivists', 3, 10), ('Saltwater', 2, 6),
]
DEVICES = [('Living room TV', 'Jellyfin for Android TV'), ('iPad', 'Swiftfin'),
           ('Laptop', 'Jellyfin Web'), ('Phone', 'Jellyfin for Android'), ('Apple TV', 'Swiftfin tvOS')]
HUES = [12, 28, 45, 160, 190, 210, 235, 265, 290, 330]


def _id(*parts) -> str:
    return hashlib.md5('|'.join(map(str, parts)).encode()).hexdigest()


def _ts(dt: datetime) -> str:
    return dt.strftime('%Y-%m-%dT%H:%M:%S.0000000Z')


class DemoJellyfin:
    def __init__(self, seed: int = 7):
        self.rng = random.Random(seed)
        self.now = datetime.now(timezone.utc).replace(microsecond=0)
        self._build()

    # ------------------------------------------------------------ generation
    def _build(self):
        r = self.rng
        self._users = [{'Id': _id('user', n), 'Name': n,
                       'Policy': {'IsAdministrator': i == 0, 'IsDisabled': False}} for i, n in enumerate(USERS)]
        self.items, self.eps = [], []
        for i, name in enumerate(MOVIES):
            self.items.append(self._item('Movie', name, i, runtime=r.randint(84, 165)))
        for i, (name, seasons, per) in enumerate(SHOWS):
            show = self._item('Series', name, 100 + i, runtime=r.choice([22, 30, 45, 55]))
            eps = []
            for s in range(1, seasons + 1):
                for e in range(1, per + 1):
                    eps.append({'Id': _id('ep', name, s, e), 'SeriesId': show['Id'], 'SeriesName': name,
                                'Name': f'Chapter {e}', 'ParentIndexNumber': s, 'IndexNumber': e,
                                'Type': 'Episode', 'RunTimeTicks': show['RunTimeTicks']})
            show['RecursiveItemCount'] = len(eps)
            self.items.append(show)
            self.eps.extend(eps)

        # taste: each person favours a few genres and is more or less active
        self.history, self.state = [], {u['Id']: {} for u in self._users}
        activity = [1.0, 0.8, 0.55, 0.35, 0.15, 0.6]
        for u, act in zip(self._users, activity):
            fav = set(r.sample(GENRES, 3))
            for it in self.items:
                bias = 0.55 if fav & set(it['Genres']) else 0.18
                if r.random() > bias * act * 1.4:
                    continue
                if it['Type'] == 'Movie':
                    self._watch_movie(u, it, finished=r.random() < 0.75)
                else:
                    self._watch_show(u, it, r.random())
            if act > 0.3:
                u['LastActivityDate'] = _ts(self.now - timedelta(minutes=r.randint(2, 60 * 30)))
            else:
                u['LastActivityDate'] = _ts(self.now - timedelta(days=r.randint(8, 30)))
        self.history.sort(key=lambda h: h[0], reverse=True)

    def _item(self, kind, name, i, runtime):
        r = self.rng
        return {'Id': _id(kind, name), 'Name': name, 'Type': kind,
                'ProductionYear': r.randint(1994, self.now.year),
                'DateCreated': _ts(self.now - timedelta(days=r.randint(3, 300), hours=r.randint(0, 23))),
                'Genres': r.sample(GENRES, r.randint(1, 3)),
                'Overview': f'{name} is an invented title used by the demo mode of Who watched what. '
                            'None of the people, titles or numbers here are real.',
                'CommunityRating': round(r.uniform(5.2, 8.9), 1),
                'OfficialRating': r.choice(['PG', 'PG-13', '12', '16', 'TV-14', None]),
                'RunTimeTicks': runtime * 600_000_000,
                'ImageTags': {'Primary': _id('img', name)[:16]},
                'BackdropImageTags': [_id('bd', name)[:16]],
                'Path': None, 'hue': HUES[i % len(HUES)],
                'DemoSize': int(r.uniform(1.5, 9) * 1e9) if kind == 'Movie' else int(r.uniform(8, 60) * 1e9)}

    def _when(self) -> datetime:
        r = self.rng
        # mostly recent, with a long tail so the Cleanup page has something to show
        days = int(r.expovariate(1 / 14)) if r.random() < 0.65 else r.randint(30, 220)
        hour = r.choice([12, 15, 18, 19, 20, 20, 21, 21, 21, 22, 22, 23, 0])
        return (self.now - timedelta(days=days)).replace(hour=hour, minute=r.randint(0, 59), second=0)

    def _session(self, u, item_id, kind, name, seconds, when):
        dev, client = self.rng.choice(DEVICES)
        method = 'Transcode (v:h264 a:aac)' if self.rng.random() < 0.2 else 'DirectPlay'
        if when > self.now:
            when = self.now - timedelta(minutes=self.rng.randint(5, 90))
        self.history.append((when, u['Id'], item_id, kind, name, client, dev, method, seconds))
        return when

    def _watch_movie(self, u, it, finished):
        rt = it['RunTimeTicks'] // 10_000_000
        when = self._when()
        if finished:
            if self.rng.random() < 0.3:     # a short false start first
                self._session(u, it['Id'], 'Movie', it['Name'], self.rng.randint(20, 400), when - timedelta(days=1))
            self._session(u, it['Id'], 'Movie', it['Name'], int(rt * self.rng.uniform(.93, 1.02)), when)
            self.state[u['Id']][it['Id']] = {'Played': True, 'PlayCount': 1, 'LastPlayedDate': _ts(when)}
        else:
            pct = self.rng.uniform(8, 80)
            self._session(u, it['Id'], 'Movie', it['Name'], int(rt * pct / 100), when)
            self.state[u['Id']][it['Id']] = {'Played': False, 'PlayedPercentage': pct,
                                              'PlaybackPositionTicks': 1, 'LastPlayedDate': _ts(when)}

    def _watch_show(self, u, show, roll):
        eps = [e for e in self.eps if e['SeriesId'] == show['Id']]
        n = len(eps) if roll < 0.35 else max(1, int(len(eps) * self.rng.uniform(.1, .9)))
        rt = show['RunTimeTicks'] // 10_000_000
        when = self._when() - timedelta(days=n // 3)
        for e in eps[:n]:
            when += timedelta(hours=self.rng.choice([0.9, 1, 20, 24, 48]))
            name = f"{show['Name']} - s{e['ParentIndexNumber']:02d}e{e['IndexNumber']:02d} - {e['Name']}"
            when = self._session(u, e['Id'], 'Episode', name, int(rt * self.rng.uniform(.9, 1.02)), when)
            self.state[u['Id']][e['Id']] = {'Played': True, 'LastPlayedDate': _ts(when)}
        self.state[u['Id']][show['Id']] = {'UnplayedItemCount': len(eps) - n, 'Played': n == len(eps)}

    # ------------------------------------------------------------ Jellyfin-compatible API
    def info(self):
        return {'Version': 'demo', 'ServerName': 'Demo server'}

    def users(self):
        return self._users

    def library(self):
        return [{k: v for k, v in it.items() if k != 'hue'} for it in self.items]

    def demo_size(self, item_id):
        return next((i['DemoSize'] for i in self.items if i['Id'] == item_id), None)

    def episodes(self):
        return self.eps

    def user_library(self, user_id):
        st = self.state.get(user_id, {})
        return [{**it, 'UserData': st.get(it['Id'], {})} for it in self.items]

    def user_played_episodes(self, user_id):
        st = self.state.get(user_id, {})
        return [{**e, 'UserData': st[e['Id']]} for e in self.eps if e['Id'] in st]

    def resume(self, user_id, limit=12):
        st = self.state.get(user_id, {})
        out = [{**it, 'UserData': st[it['Id']]} for it in self.items
               if it['Type'] == 'Movie' and st.get(it['Id'], {}).get('PlaybackPositionTicks')]
        return out[:limit]

    def next_up(self, user_id, limit=12):
        st, out = self.state.get(user_id, {}), []
        for show in self.items:
            if show['Type'] != 'Series' or not st.get(show['Id'], {}).get('UnplayedItemCount'):
                continue
            nxt = next((e for e in self.eps if e['SeriesId'] == show['Id'] and e['Id'] not in st), None)
            if nxt:
                out.append({**nxt, 'UserData': {}})
        return out[:limit]

    def playback_query(self, sql):
        return {'results': [[w.strftime('%Y-%m-%d %H:%M:%S.0000000'), *rest] for w, *rest in self.history]}

    def image(self, item_id, kind, width):
        it = next((i for i in self.items if i['Id'] == item_id), None)
        if not it:
            raise JellyfinError('not found', 404)
        return _poster_svg(it['Name'], it['hue'], backdrop=kind == 'Backdrop').encode()


def _poster_svg(title: str, hue: int, backdrop: bool) -> str:
    """Flat, two-ink 'screen print' placeholder: paper ground, one shape, title at the top."""
    w, h = (1600, 900) if backdrop else (400, 600)
    ink, paper = f'hsl({hue},55%,42%)', f'hsl({(hue + 25) % 360},30%,86%)'
    deep = f'hsl({hue},45%,20%)'
    motif = sum(map(ord, title)) % 3
    if motif == 0:    # sun over a horizon
        shape = (f'<circle cx="{w * .62}" cy="{h * .62}" r="{w * .3}" fill="{ink}"/>'
                 f'<rect y="{h * .7}" width="{w}" height="{h * .3}" fill="{deep}"/>')
    elif motif == 1:  # stacked bands
        shape = ''.join(f'<rect y="{h * (.46 + i * .11)}" width="{w}" height="{h * .07}" fill="{ink}" '
                        f'opacity="{1 - i * .2:.1f}"/>' for i in range(5))
    else:             # a door of light
        shape = (f'<rect width="{w}" height="{h}" fill="{deep}"/>'
                 f'<rect x="{w * .3}" y="{h * .38}" width="{w * .4}" height="{h * .62}" rx="{w * .2}" fill="{paper}"/>'
                 f'<rect x="{w * .3}" y="{h * .38}" width="{w * .4}" height="{h * .62}" rx="{w * .2}" fill="{ink}" opacity=".35"/>')
    words, lines, line = title.split(), [], ''
    for word in words:
        if len(line) + len(word) > 11 and line:
            lines.append(line)
            line = word
        else:
            line = f'{line} {word}'.strip()
    lines.append(line)
    fg = paper if motif == 2 else deep
    text = '' if backdrop else ''.join(
        f'<text x="26" y="{66 + i * 46}" font-size="44" font-weight="700" fill="{fg}" '
        f'font-family="Arial Narrow,Roboto Condensed,DejaVu Sans Condensed,sans-serif" font-stretch="condensed" '
        f'letter-spacing="-1">{escape(l)}</text>' for i, l in enumerate(lines))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<rect width="100%" height="100%" fill="{paper}"/>{shape}{text}</svg>')
