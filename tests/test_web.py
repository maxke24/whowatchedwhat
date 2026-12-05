import base64

import pytest

from whowatched.config import Config
from whowatched.demo import DemoJellyfin
from whowatched.jellyfin import JellyfinError
from whowatched.web import create_app


@pytest.fixture
def client(tmp_path):
    cfg = Config(demo=True, image_cache_dir=str(tmp_path))
    return create_app(cfg, DemoJellyfin()).test_client()


def test_pages_and_api(client):
    assert client.get('/').status_code == 200
    report = client.get('/api/report').get_json()
    assert report['users']
    assert set(client.get('/api/summary').get_json()) >= {'titles', 'untouched', 'played_7d'}
    uid = report['users'][0]['id']
    person = client.get(f'/api/person/{uid}').get_json()
    assert 'resume' in person and 'nextup' in person
    assert client.get('/healthz').get_json()['ok'] is True


def test_image_proxy_validates_and_caches(client, tmp_path):
    item = client.get('/api/report').get_json()['items'][0]
    r = client.get(f"/img/{item['id']}/Primary?w=300&tag={item['poster']}")
    assert r.status_code == 200 and r.mimetype == 'image/svg+xml'
    assert any(tmp_path.iterdir())
    assert client.get('/img/../etc/Primary').status_code == 404
    assert client.get(f"/img/{item['id']}/Logo").status_code == 404


def test_person_endpoint_rejects_unknown(client):
    assert client.get('/api/person/' + '0' * 32).status_code == 404
    assert client.get('/api/person/not-an-id').status_code == 404


def test_basic_auth(tmp_path):
    cfg = Config(demo=True, username='me', password='secret', image_cache_dir=str(tmp_path))
    c = create_app(cfg, DemoJellyfin()).test_client()
    assert c.get('/').status_code == 401
    assert c.get('/healthz').status_code == 200          # for container health checks
    good = base64.b64encode(b'me:secret').decode()
    bad = base64.b64encode(b'me:nope').decode()
    assert c.get('/', headers={'Authorization': f'Basic {good}'}).status_code == 200
    assert c.get('/', headers={'Authorization': f'Basic {bad}'}).status_code == 401


def test_missing_playback_plugin_degrades(tmp_path):
    class NoPlugin(DemoJellyfin):
        def playback_query(self, sql):
            raise JellyfinError('HTTP 404', 404)
    c = create_app(Config(demo=True, image_cache_dir=str(tmp_path)), NoPlugin()).test_client()
    report = c.get('/api/report').get_json()
    assert report['features']['history'] is False
    assert report['history_error'] == 'plugin-missing'
    assert report['history'] == []


def test_config_validation():
    with pytest.raises(SystemExit):
        create_app(Config(jellyfin_url='', api_key=''))
