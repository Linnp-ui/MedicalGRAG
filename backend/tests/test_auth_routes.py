"""Auth flow, endpoint protection, conversation ownership and feedback persistence.

Requires a reachable Neo4j for the marked tests; skipped otherwise.
"""

import uuid

import pytest
from fastapi.testclient import TestClient

from src.main import app
from src.core import chat_store


client = TestClient(app)


def _neo4j_up() -> bool:
    try:
        from src.core.neo4j_client import get_neo4j_client

        return bool(get_neo4j_client().verify_connectivity())
    except Exception:
        return False


needs_neo4j = pytest.mark.skipif(not _neo4j_up(), reason="Neo4j unavailable")


@pytest.fixture(autouse=True)
def _auth_overrides():
    # test_api.py installs a module-level dependency override; don't leak it here
    saved = app.dependency_overrides.copy()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    app.dependency_overrides.update(saved)


@pytest.fixture
def new_user():
    """Register a user and delete it (and its data) afterwards."""
    created = []

    def _make(password: str = "secret123") -> dict:
        username = f"test_{uuid.uuid4().hex[:10]}"
        resp = client.post(
            "/api/v1/auth/register",
            json={"username": username, "password": password, "email": f"{username}@test"},
        )
        assert resp.status_code == 200, resp.text
        created.append(username)
        return {"username": username, "password": password}

    yield _make

    for username in created:
        try:
            from src.core.neo4j_client import get_neo4j_client

            get_neo4j_client().execute_query(
                "MATCH (u:User {username: $u}) DETACH DELETE u", {"u": username}
            )
        except Exception:
            pass


def _login(user: dict) -> str:
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": user["username"], "password": user["password"]},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


# ─── Auth flow ────────────────────────────────────────────────────────────────


@needs_neo4j
def test_register_login_me(new_user):
    user = new_user()
    token = _login(user)

    resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    assert resp.json()["username"] == user["username"]


@needs_neo4j
def test_register_duplicate_rejected(new_user):
    user = new_user()
    resp = client.post(
        "/api/v1/auth/register",
        json={"username": user["username"], "password": "another1"},
    )
    assert resp.status_code == 400


@needs_neo4j
def test_login_wrong_password(new_user):
    user = new_user()
    resp = client.post(
        "/api/v1/auth/login",
        json={"username": user["username"], "password": "wrong-pass"},
    )
    assert resp.status_code == 401


def test_me_without_token_is_401():
    assert client.get("/api/v1/auth/me").status_code == 401


@pytest.mark.parametrize(
    "method,path",
    [
        ("POST", "/api/v1/query"),
        ("POST", "/api/v1/ingest"),
        ("POST", "/api/v1/cache/clear"),
        ("DELETE", "/api/v1/documents/some-id"),
        ("DELETE", "/api/v1/errors"),
        ("GET", "/api/v1/conversations"),
        ("POST", "/api/v1/feedback"),
    ],
)
def test_write_endpoints_require_auth(method, path):
    resp = client.request(method, path, json={})
    assert resp.status_code == 401, f"{method} {path} should require auth, got {resp.status_code}"


def test_upload_requires_auth():
    resp = client.post(
        "/api/v1/ingest/upload",
        files={"file": ("a.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 401


# ─── Conversation ownership ───────────────────────────────────────────────────


@needs_neo4j
def test_conversation_ownership(new_user):
    alice, bob = new_user(), new_user()
    h_alice = {"Authorization": f"Bearer {_login(alice)}"}
    h_bob = {"Authorization": f"Bearer {_login(bob)}"}

    resp = client.post("/api/v1/conversations", json={"title": "Alice chat"}, headers=h_alice)
    assert resp.status_code == 200
    conv_id = resp.json()["conversation_id"]

    resp = client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        json={"role": "user", "content": "hi"},
        headers=h_alice,
    )
    assert resp.status_code == 200

    # Bob cannot read, write, or delete Alice's conversation
    assert client.get(f"/api/v1/conversations/{conv_id}/messages", headers=h_bob).status_code == 404
    assert (
        client.post(
            f"/api/v1/conversations/{conv_id}/messages",
            json={"role": "user", "content": "intruder"},
            headers=h_bob,
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/conversations/{conv_id}", headers=h_bob).status_code == 404

    # Alice still sees her conversation and its message
    resp = client.get(f"/api/v1/conversations/{conv_id}/messages", headers=h_alice)
    assert resp.status_code == 200
    assert len(resp.json()["messages"]) == 1

    # Owner delete removes the conversation AND its message nodes
    assert client.delete(f"/api/v1/conversations/{conv_id}", headers=h_alice).status_code == 200
    resp = client.get(f"/api/v1/conversations/{conv_id}/messages", headers=h_alice)
    assert resp.status_code == 404

    from src.core.neo4j_client import get_neo4j_client

    leftovers = get_neo4j_client().execute_query(
        "MATCH (c:Conversation {id: $id})-[:HAS_MESSAGE]->(m) RETURN count(m) AS n",
        {"id": conv_id},
    )
    assert leftovers[0]["n"] == 0, "conversation still has message nodes"


@needs_neo4j
def test_delete_conversation_removes_message_nodes():
    username = f"test_{uuid.uuid4().hex[:10]}"
    try:
        from src.core.neo4j_client import get_neo4j_client

        client_db = get_neo4j_client()
        client_db.execute_query(
            "CREATE (u:User {username: $u, password_hash: 'x', created_at: 'now'})",
            {"u": username},
        )
        conv_id = chat_store.create_conversation(username, "tmp")
        msg_id = chat_store.add_message(conv_id, "user", "hello")

        assert chat_store.delete_conversation(conv_id, username) is True

        rows = client_db.execute_query(
            "MATCH (m:Message {id: $id}) RETURN count(m) AS n", {"id": msg_id}
        )
        assert rows[0]["n"] == 0, "message node orphaned by conversation delete"
        assert chat_store.delete_conversation(conv_id, username) is False
    finally:
        try:
            client_db.execute_query(
                "MATCH (u:User {username: $u}) DETACH DELETE u", {"u": username}
            )
        except Exception:
            pass


# ─── Feedback persistence ─────────────────────────────────────────────────────


@needs_neo4j
def test_feedback_persists_to_neo4j(new_user):
    user = new_user()
    headers = {"Authorization": f"Bearer {_login(user)}"}

    resp = client.post(
        "/api/v1/feedback",
        json={
            "question": "q",
            "answer": "a",
            "rating": 5,
            "metadata": {"variant": "B"},
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    feedback_id = resp.json()["feedback_id"]

    stats = client.get("/api/v1/feedback/stats").json()
    assert stats["total"] >= 1
    assert stats["distribution"]["5"] >= 1

    ab = client.get("/api/v1/feedback/ab-test").json()
    assert ab["total_feedback"] >= 1

    from src.core.neo4j_client import get_neo4j_client

    rows = get_neo4j_client().execute_query(
        "MATCH (f:Feedback {id: $id}) RETURN f.variant AS variant", {"id": feedback_id}
    )
    assert rows and rows[0]["variant"] == "B", "feedback not persisted to Neo4j"
    get_neo4j_client().execute_query("MATCH (f:Feedback {id: $id}) DELETE f", {"id": feedback_id})


@needs_neo4j
def test_message_metadata_is_json(new_user):
    """Message metadata must be stored as JSON so clients can parse it."""
    import json

    user = new_user()
    conv_id = chat_store.create_conversation(user["username"], "metadata test")
    chat_store.add_message(
        conv_id,
        "bot",
        "answer",
        metadata={"response": {"answer": "ok"}, "isError": False},
    )
    msgs = chat_store.get_messages(conv_id)
    assert len(msgs) == 1
    assert isinstance(msgs[0]["metadata"], str), "metadata should be a JSON string"
    meta = json.loads(msgs[0]["metadata"])
    assert meta["response"] == {"answer": "ok"}
    assert meta["isError"] is False
