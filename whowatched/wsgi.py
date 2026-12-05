"""WSGI entry point: `gunicorn whowatched.wsgi:app`.

Run a single worker (threads are fine): the report cache lives in process memory.
"""
from .web import create_app

app = create_app()
