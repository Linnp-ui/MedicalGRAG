"""Tests for src.chains.cypher_gen"""

from src.chains.cypher_gen import clean_cypher


class TestCleanCypher:
    def test_plain_cypher_unchanged(self):
        assert clean_cypher("MATCH (n) RETURN n") == "MATCH (n) RETURN n"

    def test_strips_cypher_fence(self):
        raw = "```cypher\nMATCH (d:Disease) RETURN d.name\n```"
        assert clean_cypher(raw) == "MATCH (d:Disease) RETURN d.name"

    def test_strips_plain_fence(self):
        raw = "```\nMATCH (n) RETURN n\n```"
        assert clean_cypher(raw) == "MATCH (n) RETURN n"

    def test_extracts_fence_with_surrounding_prose(self):
        raw = "Here is the query:\n```cypher\nMATCH (n) RETURN n\n```\nHope it helps"
        assert clean_cypher(raw) == "MATCH (n) RETURN n"

    def test_empty_input(self):
        assert clean_cypher("") == ""
