"""`python -m whowatched` — run with the built-in threaded server.

Fine for a home network; the Docker image uses gunicorn instead.
"""
from .config import Config
from .web import create_app


def main() -> None:
    cfg = Config.from_env()
    app = create_app(cfg)
    mode = 'demo data' if cfg.demo else cfg.jellyfin_url
    print(f'whowatched: http://{cfg.host}:{cfg.port}  ({mode})', flush=True)
    app.run(host=cfg.host, port=cfg.port, threaded=True)


if __name__ == '__main__':
    main()
