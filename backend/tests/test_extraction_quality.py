"""实体抽取质量过滤的单元测试"""
from src.ingestion.kg_builder import (
    Entity,
    Relationship,
    filter_extraction_results,
    MIN_ENTITY_CONFIDENCE,
)

TEXT = "患者有高血压，常见症状包括头痛、头晕。建议使用氨氯地平治疗。"
ALLOWED_TYPES = {"Disease", "Symptom", "Drug", "Treatment"}


def _entity(name: str, type: str = "Disease", **props) -> Entity:
    return Entity(name=name, type=type, properties=props)


def _rel(source: str, target: str, type: str = "HAS_SYMPTOM") -> Relationship:
    return Relationship(source=source, target=target, type=type, properties={})


class TestFilterExtractionResults:
    def test_keeps_grounded_entities(self):
        kept, _ = filter_extraction_results(
            TEXT, [_entity("高血压"), _entity("头痛", "Symptom")], [], ALLOWED_TYPES
        )
        assert [e.name for e in kept] == ["高血压", "头痛"]

    def test_drops_hallucinated_entity(self):
        kept, _ = filter_extraction_results(TEXT, [_entity("糖尿病"), _entity("高血压")], [], ALLOWED_TYPES)
        assert [e.name for e in kept] == ["高血压"]

    def test_drops_empty_and_single_char_names(self):
        kept, _ = filter_extraction_results(TEXT, [_entity(""), _entity("  "), _entity("头", "Symptom")], [], ALLOWED_TYPES)
        assert kept == []

    def test_drops_low_confidence(self):
        low = _entity("高血压", confidence=MIN_ENTITY_CONFIDENCE - 0.1)
        high = _entity("头痛", "Symptom", confidence=0.95)
        kept, _ = filter_extraction_results(TEXT, [low, high], [], ALLOWED_TYPES)
        assert [e.name for e in kept] == ["头痛"]

    def test_missing_confidence_defaults_to_kept(self):
        kept, _ = filter_extraction_results(TEXT, [_entity("高血压")], [], ALLOWED_TYPES)
        assert len(kept) == 1

    def test_normalizes_name_and_dedupes(self):
        kept, _ = filter_extraction_results(
            TEXT,
            [_entity("高血压，"), _entity(" 高血压 ")],
            [],
            ALLOWED_TYPES,
        )
        assert [e.name for e in kept] == ["高血压"]

    def test_invalid_type_falls_back_to_entity(self):
        kept, _ = filter_extraction_results(TEXT, [_entity("高血压", "Alien")], [], ALLOWED_TYPES)
        assert kept[0].type == "Entity"
        assert kept[0].types == ["Entity"]

    def test_valid_type_preserved(self):
        kept, _ = filter_extraction_results(TEXT, [_entity("头痛", "Symptom")], [], ALLOWED_TYPES)
        assert kept[0].type == "Symptom"

    def test_type_check_skipped_without_whitelist(self):
        kept, _ = filter_extraction_results(TEXT, [_entity("高血压", "Alien")], [])
        assert kept[0].type == "Alien"

    def test_relationships_require_kept_endpoints(self):
        entities = [_entity("高血压"), _entity("头痛", "Symptom")]
        rels = [_rel("高血压", "头痛"), _rel("高血压", "糖尿病")]
        _, kept_rels = filter_extraction_results(TEXT, entities, rels, ALLOWED_TYPES)
        assert [(r.source, r.target) for r in kept_rels] == [("高血压", "头痛")]

    def test_relationship_self_loop_and_duplicates_removed(self):
        entities = [_entity("高血压"), _entity("头痛", "Symptom")]
        rels = [_rel("高血压", "高血压"), _rel("高血压", "头痛"), _rel(" 高血压", "头痛 ")]
        _, kept_rels = filter_extraction_results(TEXT, entities, rels, ALLOWED_TYPES)
        assert len(kept_rels) == 1
        assert (kept_rels[0].source, kept_rels[0].target) == ("高血压", "头痛")

    def test_grounding_ignores_case_and_whitespace(self):
        text = "Patient has Hypertension and 头 痛."
        kept, _ = filter_extraction_results(
            text,
            [_entity("hypertension"), _entity("头痛", "Symptom")],
            [],
            None,
        )
        assert [e.name for e in kept] == ["hypertension", "头痛"]
