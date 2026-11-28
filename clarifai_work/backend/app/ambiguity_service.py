"""Validated Meaning Radar analysis with an explicitly limited local fallback."""
import inspect
import asyncio
import re
from difflib import SequenceMatcher
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, model_validator

from .linguistic_rag import retrieve_linguistic_knowledge

from .ambiguity_llm import (
    InvalidProviderResponse,
    ProviderNotConfigured,
    ProviderRequestFailed,
    analyze_with_provider,
    configured_provider,
    rewrite_with_provider,
)


class Interpretation(BaseModel):
    label: str | None = Field(default=None, max_length=300)
    meaning: str = Field(min_length=1, max_length=2000)
    paraphrase: str = Field(min_length=1, max_length=2000)


class AmbiguityItem(BaseModel):
    text_span: str = Field(min_length=1, max_length=1000)
    type: Literal["lexical", "structural", "semantic", "referential", "scope"]
    word_or_phrase: str = Field(min_length=1, max_length=500)
    interpretations: list[Interpretation] = Field(min_length=2, max_length=8)
    confidence: float = Field(ge=0, le=1)


class AmbiguityResult(BaseModel):
    is_ambiguous: bool
    needs_clarification: bool
    resolved_interpretation: Interpretation | None = None
    ambiguity_count: int = Field(ge=0)
    overall_explanation: str = Field(max_length=4000)
    ambiguities: list[AmbiguityItem] = Field(max_length=30)
    clarification_question: str | None = Field(default=None, max_length=1000)
    provider: str
    analysis_status: Literal["success", "fallback"]
    confidence_notice: str

    @model_validator(mode="after")
    def consistent_count(self):
        if self.ambiguity_count != len(self.ambiguities):
            raise ValueError("ambiguity_count must match ambiguities")
        if self.is_ambiguous != bool(self.ambiguities):
            raise ValueError("is_ambiguous must match ambiguities")
        if self.needs_clarification != self.is_ambiguous:
            raise ValueError("clarification state must match the ambiguity result")
        return self


class RewriteChange(BaseModel):
    original: str
    replacement: str


class SentenceRewriteResult(BaseModel):
    success: bool
    clarified_sentence: str | None = None
    changes: list[RewriteChange] = Field(default_factory=list)
    provider: str
    message: str


def _item(text, span, kind, phrase, alternatives, confidence=0.68):
    match = re.search(re.escape(span), text, re.I)
    if match is None:
        raise ValueError("The ambiguity span must appear in the input")

    def paraphrase(replacement):
        if match.start() == 0 and replacement:
            replacement = replacement[:1].upper() + replacement[1:]
        prefix = text[:match.start()]
        determiner = re.search(r"\b(?:the|a|an)\s+$", prefix, re.I)
        if determiner and re.match(r"^(?:the|a|an)\s+", replacement, re.I):
            replacement = re.sub(r"^(?:the|a|an)\s+", "", replacement, count=1, flags=re.I)
        return prefix + replacement + text[match.end():]

    return {
        "text_span": span,
        "type": kind,
        "word_or_phrase": phrase,
        "interpretations": [
            {
                "meaning": meaning,
                "paraphrase": paraphrase(replacement),
            }
            for meaning, replacement in alternatives
        ],
        "confidence": confidence,
    }


def _nearby_words(text, match, radius=5):
    before = re.findall(r"[a-z]+", text[:match.start()].lower())[-radius:]
    after = re.findall(r"[a-z]+", text[match.end():].lower())[:radius]
    return set(before + after)


def _fallback(text, conversation_context=None):
    """High-precision patterns only; this deliberately does not emulate LLM reasoning."""
    hits = []
    patterns = [
        (
            re.compile(r"\bher\s+duck\b", re.I),
            "structural",
            "duck",
            [
                ("A duck belonging to her.", "the duck that belongs to her"),
                ("She lowered or bent her body.", "her as she ducked"),
            ],
        ),
        (
            re.compile(r"\bthe chicken is ready to eat\b", re.I),
            "structural",
            "ready to eat",
            [
                ("The chicken is prepared to be eaten.", "ready to be eaten"),
                ("The chicken is ready to eat food.", "ready to eat its food"),
            ],
        ),
        (
            re.compile(r"\bvisiting relatives can be boring\b", re.I),
            "structural",
            "visiting relatives",
            [
                ("Relatives who are visiting can be boring.", "Relatives who are visiting"),
                ("The activity of visiting relatives can be boring.", "Visiting one's relatives"),
            ],
        ),
        (
            re.compile(r"\bwith\s+(?:(?:a|the)\s+)?telescope\b", re.I),
            "structural",
            "with a telescope",
            [
                ("The speaker used a telescope to watch.", "using a telescope"),
                ("The man being watched had a telescope.", "who had a telescope"),
            ],
        ),
        (
            re.compile(r"\bold\s+men\s+and\s+women\b", re.I),
            "structural",
            "old men and women",
            [
                ("Both the men and the women were old.", "old men and old women"),
                ("The men were old; the women's ages are unspecified.", "old men and women of any age"),
            ],
        ),
    ]
    for pattern, kind, phrase, alternatives in patterns:
        match = pattern.search(text)
        if pattern.pattern == r"\bher\s+duck\b" and match:
            tail = text[match.end():]
            head = text[:match.start()]
            if re.match(r"\s+(?:swim|swims|swimming|quack|quacks|waddle|waddles)\b", tail, re.I):
                continue
            if re.search(r"\b(?:bird|mallard|pet|quacking)\b", head + tail, re.I):
                continue
        if match:
            hits.append(_item(text, match.group(0), kind, phrase, alternatives))

    bank = re.search(r"\bbank\b", text, re.I)
    if bank:
        words = _nearby_words(text, bank)
        financial = {"account", "cash", "money", "loan", "deposit", "atm", "finance"}
        riverside = {"river", "shore", "water", "fishing", "stream", "riverside"}
        medical = {"blood", "donor", "donors", "transfusion"}
        if not (words & (financial | riverside | medical)):
            hits.append(_item(text, bank.group(0), "lexical", "bank", [
                    ("A financial institution.", "the financial institution"),
                    ("Land alongside a river.", "the river bank"),
            ]))
    bat = re.search(r"\bbat\b", text, re.I)
    if bat:
        words = _nearby_words(text, bat)
        sports = {"baseball", "cricket", "ball", "pitch", "sports"}
        animal = {"cave", "flying", "wings", "mammal", "nocturnal"}
        if not (words & sports) and not (words & animal):
            hits.append(_item(text, bat.group(0), "lexical", "bat", [
                ("A flying mammal.", "flying mammal"),
                ("A piece of sports equipment.", "baseball bat"),
            ]))
    ring = re.search(r"\bring\b", text, re.I)
    if ring:
        words = _nearby_words(text, ring)
        jewelry = {"diamond", "wedding", "engagement", "gold", "jewelry"}
        call = {"phone", "telephone", "called", "call", "answered"}
        if not (words & jewelry) and not (words & call):
            hits.append(_item(text, ring.group(0), "lexical", "ring", [
                ("A piece of jewelry.", "piece of jewelry"),
                ("A telephone call.", "phone call"),
            ]))

    for match in re.finditer(r"\b(?:he|she|they|it)\b", text, re.I):
        before = text[:match.start()]
        names = re.findall(r"\b[A-Z][a-z]+\b", before)
        if len(set(names)) >= 2 and re.search(
            r"\b(?:told|said|explained|warned|assured)\b", before, re.I
        ):
            if not any(hit["text_span"].lower() == match.group(0).lower() for hit in hits):
                hits.append(_item(text, match.group(0), "referential", match.group(0), [
                    ("The pronoun refers to the first person or thing mentioned.", names[0]),
                    ("The pronoun refers to the other person or thing mentioned.", names[1]),
                ]))
                break

    scope = re.search(r"\beveryone\s+didn'?t\b", text, re.I)
    if scope:
        hits.append(_item(text, scope.group(0), "scope", scope.group(0), [
            ("Not everyone did the action.", "not everyone did"),
            ("No one did the action.", "no one did"),
        ]))
    return hits


def _validated_result(text, payload, provider, status):
    if not isinstance(payload, dict):
        raise ValueError("The model response must be a JSON object")
    if type(payload.get("is_ambiguous")) is not bool:
        raise ValueError("The model response must include a boolean ambiguity result")
    if type(payload.get("needs_clarification")) is not bool:
        raise ValueError("The model response must include a boolean clarification result")
    if not isinstance(payload.get("overall_explanation"), str):
        raise ValueError("The model response must include an explanation")
    if "clarification_question" not in payload:
        raise ValueError("The model response must include clarification_question")
    if "ambiguities" not in payload:
        raise ValueError("The model response must include ambiguities")
    raw_items = payload["ambiguities"]
    if not isinstance(raw_items, list):
        raise ValueError("The model returned an invalid ambiguities list")
    if payload["is_ambiguous"] != bool(raw_items):
        raise ValueError("The model ambiguity result does not match its findings")
    items = []
    for item in raw_items:
        validated = AmbiguityItem.model_validate(item)
        if validated.text_span not in text:
            raise ValueError("The model returned a span that is not in the input")
        items.append(validated)
    return AmbiguityResult(
        is_ambiguous=bool(items),
        needs_clarification=payload["needs_clarification"],
        resolved_interpretation=payload.get("resolved_interpretation"),
        ambiguity_count=len(items),
        overall_explanation=payload["overall_explanation"][:4000],
        ambiguities=items,
        clarification_question=payload.get("clarification_question"),
        provider=provider,
        analysis_status=status,
        confidence_notice="Confidence is an estimate, not a calibrated or guaranteed probability.",
    ).model_dump()

async def analyze_meaning(
    text,
    conversation_context=None,
    allow_external_provider=False,
):
    try:
        # Retrieve relevant linguistic knowledge.
        try:
            retrieved_knowledge = await asyncio.to_thread(
                retrieve_linguistic_knowledge,
                text,
                top_k=5,
                min_relevance=0.30,
            )
        except Exception:
            retrieved_knowledge = []

        # Prepare provider arguments.
        provider_kwargs = {
            "conversation_context": conversation_context,
            "allow_external_provider": allow_external_provider,
        }

        # Support both the updated provider and older test mocks.
        provider_signature = inspect.signature(analyze_with_provider)

        supports_retrieval = (
            "retrieved_knowledge" in provider_signature.parameters
            or any(
                parameter.kind == inspect.Parameter.VAR_KEYWORD
                for parameter in provider_signature.parameters.values()
            )
        )

        if supports_retrieval:
            provider_kwargs["retrieved_knowledge"] = retrieved_knowledge

        # Analyze the complete sentence.
        provider, payload = await analyze_with_provider(
            text,
            **provider_kwargs,
        )

        return _validated_result(text, payload, provider, "success")

    except (
        ProviderNotConfigured,
        InvalidProviderResponse,
        ProviderRequestFailed,
        ValidationError,
        ValueError,
    ):
        provider = configured_provider(allow_external_provider) or "none"
        hits = _fallback(text, conversation_context)

        return _validated_result(text, {
            "ambiguities": hits,
            "is_ambiguous": bool(hits),
            "needs_clarification": bool(hits),
            "resolved_interpretation": _fallback_resolved(
                text, conversation_context
            ),
            "overall_explanation": (
                "The local fallback found possible ambiguity using limited linguistic patterns."
                if hits else
                "No significant ambiguity detected by the limited local fallback."
            ),
            "clarification_question": (
                "Which interpretation did you intend?" if hits else None
            ),
        }, provider, "fallback")

def _fallback_resolved(text, conversation_context=None):
    bank = re.search(r"\bbank\b", text, re.I)
    if bank:
        words = _nearby_words(text, bank)
        if words & {"account", "cash", "money", "loan", "deposit", "atm", "finance"}:
            return {"label": "Financial bank", "meaning": "A financial institution.", "paraphrase": text}
        if words & {"river", "shore", "water", "fishing", "stream", "riverside"}:
            return {"label": "River bank", "meaning": "Land alongside a river.", "paraphrase": text}
        if words & {"blood", "donor", "donors", "transfusion"}:
            return {"label": "Blood bank", "meaning": "A facility that collects and stores donated blood.", "paraphrase": text}
    bat = re.search(r"\bbat\b", text, re.I)
    if bat:
        words = _nearby_words(text, bat)
        if words & {"baseball", "cricket", "ball", "pitch", "sports"}:
            return {"label": "Sports equipment", "meaning": "An implement used to hit a ball.", "paraphrase": text}
        if words & {"cave", "flying", "wings", "mammal", "nocturnal"}:
            return {"label": "Animal", "meaning": "A flying mammal.", "paraphrase": text}
    return None


def _diff_changes(original, rewritten):
    matcher = SequenceMatcher(a=original, b=rewritten)
    return [
        {"original": original[i1:i2], "replacement": rewritten[j1:j2]}
        for tag, i1, i2, j1, j2 in matcher.get_opcodes()
        if tag != "equal"
    ]


async def rewrite_sentence(
    sentence,
    text_span,
    selected_meaning,
    conversation_context=None,
    desired_tone="conversational",
    allow_external_provider=False,
):
    if not sentence.strip() or not text_span or text_span not in sentence:
        raise ValueError("The selected phrase must appear in the sentence")
    if not selected_meaning.strip():
        raise ValueError("A selected interpretation is required")
    try:
        provider, payload = await rewrite_with_provider(
            sentence=sentence,
            text_span=text_span,
            selected_meaning=selected_meaning,
            conversation_context=conversation_context,
            desired_tone=desired_tone,
            allow_external_provider=allow_external_provider,
        )
        if (
            not isinstance(payload, dict)
            or type(payload.get("safe_to_rewrite")) is not bool
            or not isinstance(payload.get("clarified_sentence"), (str, type(None)))
        ):
            raise ValueError("The model returned an invalid rewrite")
        rewritten = payload["clarified_sentence"]
        if not payload["safe_to_rewrite"] or not rewritten or not rewritten.strip():
            return SentenceRewriteResult(
                success=False,
                provider=provider,
                message="A safe rewrite was unavailable. Please edit the sentence manually.",
            ).model_dump()
        rewritten = rewritten.strip()
        if len(rewritten) > 10000 or rewritten == sentence.strip():
            return SentenceRewriteResult(
                success=False,
                provider=provider,
                message="A safe, clarifying rewrite was unavailable. Please edit the sentence manually.",
            ).model_dump()
        return SentenceRewriteResult(
            success=True,
            clarified_sentence=rewritten,
            changes=_diff_changes(sentence.strip(), rewritten),
            provider=provider,
            message="Review this suggested rewrite before using it.",
        ).model_dump()
    except (
        ProviderNotConfigured,
        InvalidProviderResponse,
        ProviderRequestFailed,
        ValidationError,
        ValueError,
    ):
        return SentenceRewriteResult(
            success=False,
            provider=configured_provider(allow_external_provider) or "none",
            message="Automatic rewriting is unavailable. Please edit the sentence manually.",
        ).model_dump()
