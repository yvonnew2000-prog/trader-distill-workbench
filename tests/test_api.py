import base64, os, importlib
from fastapi.testclient import TestClient


def client(tmp_path, monkeypatch, pw=""):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setenv("APP_PASSWORD", pw)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    import app.main as m
    importlib.reload(m)
    return TestClient(m.app)


def test_docs_roundtrip_and_path_guard(tmp_path, monkeypatch):
    c = client(tmp_path, monkeypatch)
    assert c.put("/api/doc", params={"path": "data/users/owner/p1"}, json={"name": "x"}).status_code == 200
    assert c.get("/api/doc", params={"path": "data/users/owner/p1"}).json() == {"exists": True, "data": {"name": "x"}}
    assert c.get("/api/list", params={"col": "data/users/owner"}).json() == [{"id": "p1", "data": {"name": "x"}}]
    assert c.get("/api/doc", params={"path": "market/BTC/1d"}).status_code == 400
    c.delete("/api/doc", params={"path": "data/users/owner/p1"})
    assert c.get("/api/doc", params={"path": "data/users/owner/p1"}).json()["exists"] is False


def test_password(tmp_path, monkeypatch):
    c = client(tmp_path, monkeypatch, pw="s3cret")
    assert c.get("/api/status").status_code == 401
    h = {"Authorization": "Basic " + base64.b64encode(b"u:s3cret").decode()}
    assert c.get("/api/status", headers=h).status_code == 200
    assert c.get("/healthz").status_code == 200


def test_claude_without_key(tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    c = client(tmp_path, monkeypatch)
    r = c.post("/api/claude", json={"prompt": "hi"})
    assert r.status_code == 503 and r.json()["error"] == "no_key"
