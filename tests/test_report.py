from whowatched.config import Config, _parse_path_map
from whowatched.demo import DemoJellyfin
from whowatched.report import SizeResolver, build_report, parse_history, summary, watch_status


def test_watch_status_movie():
    movie = {'Type': 'Movie'}
    assert watch_status(movie, {'Played': True})['status'] == 'watched'
    assert watch_status(movie, {'PlayedPercentage': 40})['status'] == 'partial'
    assert watch_status(movie, {})['status'] == 'none'


def test_watch_status_series():
    show = {'Type': 'Series', 'RecursiveItemCount': 10}
    assert watch_status(show, {'UnplayedItemCount': 0})['status'] == 'watched'
    part = watch_status(show, {'UnplayedItemCount': 7})
    assert part['status'] == 'partial' and part['seen'] == 3
    assert watch_status(show, {'UnplayedItemCount': 10})['status'] == 'none'


def test_path_map_longest_prefix_wins(tmp_path):
    (tmp_path / 'a' / 'Movie').mkdir(parents=True)
    (tmp_path / 'a' / 'Movie' / 'm.mkv').write_bytes(b'x' * 1000)
    (tmp_path / 'a' / 'Movie' / 'm.srt').write_bytes(b'x' * 24)
    pm = _parse_path_map(f'/media={tmp_path}/nope, /media/movies={tmp_path}/a')
    assert pm[0][0] == '/media/movies'
    sizes = SizeResolver(pm)
    assert sizes.local_path('/media/movies/Movie/m.mkv') == f'{tmp_path}/a/Movie/m.mkv'
    assert sizes.size('/media/movies/Movie/m.mkv', is_movie=True) == 1024
    assert sizes.size('/elsewhere/x.mkv', is_movie=True) is None
    assert SizeResolver([]).size('/media/movies/Movie/m.mkv', True) is None


def test_parse_history_links_episodes_and_renamed_movies():
    result = {'results': [
        ['2026-01-02 20:00:00.1234567', 'u1', 'ep1', 'Episode', 'Show - s01e02 - Pilot', 'Web', 'Laptop', 'DirectPlay', '1500'],
        ['2026-01-02 19:00:00.0000000', 'u1', 'gone', 'Episode', 'Show - s01e01 - Start', 'Web', 'Laptop', 'DirectPlay', '1400'],
        ['2026-01-01 21:00:00.0000000', 'u2', 'oldid', 'Movie', 'Some Film', 'TV', 'TV', 'Transcode (v:h264)', '6000'],
    ]}
    rows = parse_history(result, {'ep1': 'show1'}, {'show1', 'film1'}, {'show': 'show1', 'some film': 'film1'})
    assert rows[0]['top'] == 'show1' and rows[0]['episode'] == 'S01E02 · Pilot' and rows[0]['title'] == 'Show'
    assert rows[1]['top'] == 'show1'                     # deleted episode -> series by name
    assert rows[2]['top'] == 'film1' and rows[2]['method'] == 'transcode'
    assert rows[0]['t'].endswith('+00:00')


def test_demo_report_end_to_end():
    cfg = Config(demo=True)
    report = build_report(DemoJellyfin(), cfg)
    assert len(report['users']) == 6
    assert report['items'] and report['history']
    assert report['features'] == {'history': True, 'sizes': True, 'demo': True}
    assert all(h['top'] for h in report['history'])     # every demo play maps to a title
    s = summary(report)
    assert s['titles'] == len(report['items'])
    assert 0 <= s['untouched'] <= s['titles']


def test_hidden_users_are_dropped_everywhere():
    cfg = Config(demo=True, hide_users={'alex'})
    report = build_report(DemoJellyfin(), cfg)
    names = {u['name'] for u in report['users']}
    ids = {u['id'] for u in report['users']}
    assert 'Alex' not in names
    assert all(h['user'] in ids for h in report['history'])
    assert all(set(i['watch']) == ids for i in report['items'])
