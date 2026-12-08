from fastapi.testclient import TestClient
from app.main import app


def test_health_endpoint():
    client = TestClient(app)
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["service"] == "findly-ai-engine"
    assert data["status"] == "ok"
    assert "integrations" in data
