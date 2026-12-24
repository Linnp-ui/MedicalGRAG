"""Self-check for auth module: password hashing, JWT encode/decode."""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from src.api.auth import hash_password, verify_password, create_access_token, decode_token


def test_password_hashing():
    pw = "test-password-123"
    h = hash_password(pw)
    assert h != pw, "Hash should differ from plaintext"
    assert verify_password(pw, h), "Correct password should verify"
    assert not verify_password("wrong-password", h), "Wrong password should fail"
    print("PASS: password hashing")


def test_jwt_roundtrip():
    token = create_access_token("alice")
    assert token, "Token should be non-empty"
    username = decode_token(token)
    assert username == "alice", f"Expected 'alice', got {username}"
    print("PASS: JWT encode/decode roundtrip")


def test_jwt_invalid():
    result = decode_token("invalid-token-garbage")
    assert result is None, "Invalid token should return None"
    print("PASS: invalid token rejected")


if __name__ == "__main__":
    test_password_hashing()
    test_jwt_roundtrip()
    test_jwt_invalid()
    print("\nAll auth self-checks passed.")
