"""Chat conversation persistence in Neo4j."""

import uuid
import json
import time
from typing import List, Optional, Dict, Any
from loguru import logger


def _get_neo4j():
    from .neo4j_client import get_neo4j_client
    return get_neo4j_client()


def create_conversation(user_id: str, title: str = "New Conversation") -> str:
    """Create a new conversation for a user, return conversation_id."""
    client = _get_neo4j()
    conv_id = str(uuid.uuid4())
    created_at = time.time()

    client.execute_query(
        """
        MATCH (u:User {username: $user_id})
        CREATE (c:Conversation {
            id: $conv_id,
            title: $title,
            created_at: $created_at,
            updated_at: $created_at
        })
        CREATE (u)-[:HAS_CONVERSATION]->(c)
        """,
        {"user_id": user_id, "conv_id": conv_id, "title": title, "created_at": created_at},
    )
    logger.info(f"Conversation created: {conv_id} for user {user_id}")
    return conv_id


def add_message(
    conversation_id: str,
    role: str,
    content: str,
    metadata: Optional[Dict[str, Any]] = None,
) -> str:
    """Add a message to a conversation, return message_id."""
    client = _get_neo4j()
    msg_id = str(uuid.uuid4())
    timestamp = time.time()

    # JSON so clients can parse it back (str() produced Python repr)
    meta_str = json.dumps(metadata, ensure_ascii=False) if metadata else "{}"

    client.execute_query(
        """
        MATCH (c:Conversation {id: $conv_id})
        CREATE (m:Message {
            id: $msg_id,
            role: $role,
            content: $content,
            metadata: $meta,
            timestamp: $timestamp
        })
        CREATE (c)-[:HAS_MESSAGE]->(m)
        SET c.updated_at = $timestamp
        """,
        {
            "conv_id": conversation_id,
            "msg_id": msg_id,
            "role": role,
            "content": content,
            "meta": meta_str,
            "timestamp": timestamp,
        },
    )
    return msg_id


def get_conversations(user_id: str) -> List[Dict[str, Any]]:
    """Get all conversations for a user, sorted by updated_at desc."""
    client = _get_neo4j()
    results = client.execute_query(
        """
        MATCH (u:User {username: $user_id})-[:HAS_CONVERSATION]->(c:Conversation)
        RETURN c.id AS id, c.title AS title,
               c.created_at AS created_at, c.updated_at AS updated_at
        ORDER BY c.updated_at DESC
        """,
        {"user_id": user_id},
    )
    return [dict(r) for r in results]


def get_messages(conversation_id: str) -> List[Dict[str, Any]]:
    """Get all messages for a conversation, ordered by timestamp."""
    client = _get_neo4j()
    results = client.execute_query(
        """
        MATCH (c:Conversation {id: $conv_id})-[:HAS_MESSAGE]->(m:Message)
        RETURN m.id AS id, m.role AS role, m.content AS content,
               m.metadata AS metadata, m.timestamp AS timestamp
        ORDER BY m.timestamp ASC
        """,
        {"conv_id": conversation_id},
    )
    return [dict(r) for r in results]


def owns_conversation(user_id: str, conversation_id: str) -> bool:
    """True if the conversation belongs to the user. One Cypher round-trip."""
    client = _get_neo4j()
    results = client.execute_query(
        """
        MATCH (u:User {username: $user_id})-[:HAS_CONVERSATION]->(c:Conversation {id: $conv_id})
        RETURN 1 AS owns
        """,
        {"user_id": user_id, "conv_id": conversation_id},
    )
    return bool(results)


def delete_conversation(conversation_id: str, user_id: str) -> bool:
    """Delete a conversation and its messages. Verify ownership."""
    client = _get_neo4j()
    results = client.execute_query(
        """
        MATCH (u:User {username: $user_id})-[:HAS_CONVERSATION]->(c:Conversation {id: $conv_id})
        OPTIONAL MATCH (c)-[:HAS_MESSAGE]->(m:Message)
        WITH c, collect(m) AS messages
        FOREACH (msg IN messages | DETACH DELETE msg)
        DETACH DELETE c
        RETURN 1 AS deleted
        """,
        {"user_id": user_id, "conv_id": conversation_id},
    )
    deleted = results[0]["deleted"] if results else 0
    return deleted > 0


def rename_conversation(conversation_id: str, user_id: str, title: str) -> bool:
    """Rename a conversation. Verify ownership."""
    client = _get_neo4j()
    results = client.execute_query(
        """
        MATCH (u:User {username: $user_id})-[:HAS_CONVERSATION]->(c:Conversation {id: $conv_id})
        SET c.title = $title, c.updated_at = $timestamp
        RETURN count(c) AS updated
        """,
        {"user_id": user_id, "conv_id": conversation_id, "title": title, "timestamp": time.time()},
    )
    updated = results[0]["updated"] if results else 0
    return updated > 0
