"""Self-check for streaming sentence splitting logic."""

import re


def split_sentences(answer: str) -> list:
    """Mirror the splitting logic used in /query/stream endpoint."""
    sentences = re.split(r'(?<=[。！？；!?;.])\s*', answer)
    return [s for s in sentences if s.strip()]


def test_chinese_sentences():
    text = "高血压是一种常见疾病。它需要长期管理。饮食控制很重要；适量运动也有帮助。"
    result = split_sentences(text)
    assert len(result) == 4, f"Expected 4 sentences, got {len(result)}: {result}"
    assert result[0] == "高血压是一种常见疾病。"
    assert result[3] == "适量运动也有帮助。"
    print("PASS: Chinese sentence splitting")


def test_english_sentences():
    text = "This is a test. It has two sentences! Right?"
    result = split_sentences(text)
    assert len(result) == 3, f"Expected 3, got {len(result)}"
    print("PASS: English sentence splitting")


def test_no_trailing_punctuation():
    text = "第一句。第二句没有结尾标点"
    result = split_sentences(text)
    assert len(result) == 2, f"Expected 2, got {len(result)}"
    print("PASS: handles missing trailing punctuation")


def test_empty():
    assert split_sentences("") == []
    assert split_sentences("   ") == []
    print("PASS: empty input")


if __name__ == "__main__":
    test_chinese_sentences()
    test_english_sentences()
    test_no_trailing_punctuation()
    test_empty()
    print("\nAll streaming split self-checks passed.")
