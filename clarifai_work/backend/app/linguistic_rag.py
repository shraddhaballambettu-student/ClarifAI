"""Linguistic knowledge retrieval for ClarifAI Meaning Radar."""

import json
import re
from functools import lru_cache
from pathlib import Path

from .semantic import cosine, embed_texts


KNOWLEDGE_PATH = (
    Path(__file__).resolve().parent
    / "linguistic_data"
    / "knowledge.jsonl"
)


def _load_knowledge():
    if not KNOWLEDGE_PATH.is_file():
        return []

    entries = []

    with KNOWLEDGE_PATH.open("r", encoding="utf-8-sig") as file:
        for line_number, line in enumerate(file, start=1):
            if not line.strip():
                continue

            try:
                item = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(
                    f"Invalid JSON in linguistic knowledge line {line_number}"
                ) from exc

            if not isinstance(item, dict):
                continue

            if not all(
                isinstance(item.get(field), str)
                for field in ("id", "category", "content")
            ):
                continue

            item["examples"] = [
                example
                for example in item.get("examples", [])
                if isinstance(example, str)
            ]

            entries.append(item)

    return entries


@lru_cache(maxsize=1)
def _knowledge_index():
    entries = _load_knowledge()

    if not entries:
        return entries, None

    texts = [
        f"{item['category']}: {item['content']} "
        + " ".join(item["examples"])
        for item in entries
    ]

    try:
        vectors = embed_texts(texts)
    except Exception:
        vectors = None

    return entries, vectors


def _tokens(text):
    return set(re.findall(r"[a-z]+(?:'[a-z]+)?", text.lower()))


def _lexical_score(query, item):
    query_tokens = _tokens(query)
    content = item["content"] + " " + " ".join(item["examples"])
    item_tokens = _tokens(content)

    if not query_tokens or not item_tokens:
        return 0.0

    return len(query_tokens & item_tokens) / len(query_tokens)

def retrieve_linguistic_knowledge(query, top_k=5, min_relevance=0.30):
    """Retrieve relevant knowledge using embeddings or lexical fallback."""

    if not isinstance(query, str) or not query.strip():
        return []

    top_k = max(1, min(int(top_k), 10))
    min_relevance = max(0.0, min(float(min_relevance), 1.0))

    entries, vectors = _knowledge_index()

    if not entries:
        return []

    scored = []

    if vectors is not None:
        try:
            query_vector = embed_texts([query])[0]

            for item, vector in zip(entries, vectors):
                score = cosine(query_vector, vector)
                scored.append((score, item))
        except Exception:
            scored = []

    if not scored:
        for item in entries:
            score = _lexical_score(query, item)
            scored.append((score, item))

    scored.sort(key=lambda pair: pair[0], reverse=True)

    return [
        {
            "id": item["id"],
            "category": item["category"],
            "content": item["content"],
            "examples": item["examples"],
            "relevance_score": round(float(score), 4),
        }
        for score, item in scored
        if score >= min_relevance
    ][:top_k]

def clear_knowledge_cache():
    """Clear cached knowledge and embeddings after updating the corpus."""
    _knowledge_index.cache_clear()
