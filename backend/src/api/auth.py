"""JWT authentication and user management."""

from datetime import datetime, timedelta
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError, jwt
from passlib.context import CryptContext
from pydantic import BaseModel
from loguru import logger

from ..core.config import get_settings

settings = get_settings()

# Password hashing
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# JWT config
if settings.jwt_secret:
    SECRET_KEY = settings.jwt_secret
elif settings.debug:
    SECRET_KEY = "medicalgraph-dev-secret-change-in-production"
    logger.warning("JWT_SECRET not set — using development secret because DEBUG=true")
else:
    # Fail fast: a guessable default secret would let anyone forge tokens
    raise RuntimeError("JWT_SECRET must be set when DEBUG=false")
ALGORITHM = "HS256"
EXPIRY_HOURS = settings.jwt_expiry_hours or 24

# Bearer token scheme
bearer_scheme = HTTPBearer(auto_error=False)


# ─── Schemas ──────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    username: str
    password: str


class UserLogin(BaseModel):
    username: str
    password: str


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class UserResponse(BaseModel):
    username: str
    created_at: Optional[str] = None


# ─── Password helpers ─────────────────────────────────────────────────────────

def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


# ─── JWT helpers ──────────────────────────────────────────────────────────────

def create_access_token(username: str) -> str:
    expire = datetime.utcnow() + timedelta(hours=EXPIRY_HOURS)
    payload = {"sub": username, "exp": expire}
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> Optional[str]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
        return username
    except JWTError:
        return None


# ─── Dependency ───────────────────────────────────────────────────────────────

async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> str:
    """Extract and validate JWT token, return username."""
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    username = decode_token(credentials.credentials)
    if username is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return username


async def get_optional_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> Optional[str]:
    """Like get_current_user but returns None instead of raising."""
    if credentials is None:
        return None
    return decode_token(credentials.credentials)


# ─── User store (Neo4j) ───────────────────────────────────────────────────────

def _get_neo4j():
    from ..core.neo4j_client import get_neo4j_client
    return get_neo4j_client()


def create_user(username: str, password: str) -> UserResponse:
    """Create a new user in Neo4j."""
    client = _get_neo4j()
    password_hash = hash_password(password)

    # Check if exists
    existing = client.execute_query(
        "MATCH (u:User {username: $username}) RETURN u.username LIMIT 1",
        {"username": username},
    )
    if existing:
        raise HTTPException(status_code=400, detail="Username already exists")

    created_at = datetime.utcnow().isoformat()
    client.execute_query(
        "CREATE (u:User {username: $username, password_hash: $hash, created_at: $created_at})",
        {"username": username, "hash": password_hash, "created_at": created_at},
    )
    logger.info(f"User created: {username}")
    return UserResponse(username=username, created_at=created_at)


def authenticate_user(username: str, password: str) -> Optional[str]:
    """Verify credentials, return JWT token if valid."""
    client = _get_neo4j()
    result = client.execute_query(
        "MATCH (u:User {username: $username}) RETURN u.password_hash AS hash",
        {"username": username},
    )
    if not result:
        return None
    stored_hash = result[0]["hash"]
    if not verify_password(password, stored_hash):
        return None
    return create_access_token(username)
