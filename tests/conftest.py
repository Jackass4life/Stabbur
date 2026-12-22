import os
import shutil
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("OFF_ENABLED", "false")
os.environ.setdefault("DB_PATH", "/tmp/stabbur-test-import.db")

from app.core.config import Config  # noqa: E402
from app.main import create_app      # noqa: E402

X = {"x-requested-with": "stabbur"}
PW = "testtest123"


def build(tmp_path, modules=("all",), disabled=(), db=None):
    path = str(tmp_path / "t.db")
    if db:
        shutil.copy(db, path)
    cfg = Config(db_path=path, modules=list(modules), disabled=list(disabled), off_enabled=False)
    return create_app(cfg)


class Api:
    """Lille hjælper: TestClient der altid sender CSRF-headeren og fejler tydeligt."""
    def __init__(self, client):
        self.c = client

    def __getattr__(self, verb):
        def call(path, expect=200, **kw):
            if verb != "get":
                kw.setdefault("headers", {}).update(X)
            r = getattr(self.c, verb)("/api" + path, **kw)
            assert r.status_code == expect, f"{verb.upper()} {path}: {r.status_code} {r.text}"
            return r.json() if r.headers.get("content-type", "").startswith("application/json") else r
        return call


@pytest.fixture
def api(tmp_path):
    with TestClient(build(tmp_path)) as client:
        a = Api(client)
        a.post("/auth/setup", json={"username": "admin", "password": PW})
        yield a


@pytest.fixture(autouse=True)
def _reset_throttle():
    """Brute-force-tælleren ligger i hukommelsen; nulstil den mellem tests."""
    from app.modules.auth import security
    security._fails.clear()
    yield
