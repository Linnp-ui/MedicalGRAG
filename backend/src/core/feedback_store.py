"""Feedback persistence in Neo4j (was an in-memory list — lost on restart)."""

import json
import time
import uuid
from typing import Any, Dict, Optional

from loguru import logger


def _get_neo4j():
    from .neo4j_client import get_neo4j_client
    return get_neo4j_client()


def save_feedback(
    username: str,
    question: str,
    answer: str,
    rating: int,
    corrected_answer: Optional[str] = None,
    session_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> str:
    """Persist one feedback record, return its id."""
    feedback_id = str(uuid.uuid4())
    variant = (metadata or {}).get("variant", "A")
    _get_neo4j().execute_query(
        """
        CREATE (f:Feedback {
            id: $id, user: $user, question: $question, answer: $answer,
            rating: $rating, corrected_answer: $corrected_answer,
            session_id: $session_id, variant: $variant,
            metadata: $metadata, timestamp: $timestamp
        })
        """,
        {
            "id": feedback_id,
            "user": username,
            "question": question,
            "answer": answer,
            "rating": rating,
            "corrected_answer": corrected_answer,
            "session_id": session_id,
            "variant": variant,
            "metadata": json.dumps(metadata or {}, ensure_ascii=False),
            "timestamp": time.time(),
        },
    )
    logger.info(f"Feedback recorded: {feedback_id}, rating={rating}")
    return feedback_id


def _aggregate() -> tuple[int, float, list[Dict[str, Any]]]:
    """Single round-trip aggregate: total, avg rating, per-row items."""
    results = _get_neo4j().execute_query(
        """
        MATCH (f:Feedback)
        RETURN count(f) AS total, coalesce(avg(f.rating), 0) AS avg_rating,
               collect({rating: f.rating, variant: f.variant}) AS items
        """
    )
    if not results:
        return 0, 0.0, []
    row = results[0]
    return row["total"], row["avg_rating"], row["items"] or []


def get_stats() -> Dict[str, Any]:
    total, avg_rating, items = _aggregate()
    distribution = {str(i): 0 for i in range(1, 6)}
    for item in items:
        key = str(item["rating"])
        if key in distribution:
            distribution[key] += 1
    return {
        "total": total,
        "avg_rating": round(avg_rating, 2),
        "distribution": distribution,
        "count": total,
    }


def get_ab_stats() -> Dict[str, Any]:
    total, _, items = _aggregate()

    def is_variant(item: Any, variant: str) -> bool:
        return (item.get("variant") or "A") == variant

    group_a = [i for i in items if is_variant(i, "A")]
    group_b = [i for i in items if is_variant(i, "B")]
    avg_a = sum(i["rating"] for i in group_a) / len(group_a) if group_a else 0
    avg_b = sum(i["rating"] for i in group_b) / len(group_b) if group_b else 0
    improvement = ((avg_b - avg_a) / avg_a * 100) if avg_a > 0 else None
    return {
        "total_feedback": total,
        "avg_rating_a": round(avg_a, 2),
        "avg_rating_b": round(avg_b, 2),
        "count_a": len(group_a),
        "count_b": len(group_b),
        "improvement_pct": round(improvement, 2) if improvement is not None else None,
    }
