import json, io, random, secrets
from datetime import datetime, timedelta
from pathlib import Path
from starlette.concurrency import run_in_threadpool
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from starlette.staticfiles import StaticFiles
import fitz
from .config import settings
from .database import Base, engine, get_db, SessionLocal
from .models import User, Conversation, Message, IntentPassport, StudyResult, UserDocument, Feedback, AmbiguityCorrection, DocumentChunk, EmailActionToken, EmailVerificationStatus, DirectConversation, DirectMessage, PendingDirectMessage, PendingChatMessage
from .schemas import RegisterIn, LoginIn, ConversationIn, MessageIn, IntentIn, PreferenceIn, FeedbackIn, StudyAnswerIn, StudyQuizIn, StudyFlashcardsIn, AmbiguityAnalyzeIn, AmbiguityResolveIn, MeaningRadarAnalyzeIn, MeaningRadarRewriteIn, ChatAnalysisIn, ChatRewriteIn, ChatConfirmIn, ChatCancelIn, AmbiguityCorrectionIn
from .security import hash_password, verify_password, create_token, current_user, user_from_token
from .ai import analyze_text, semantic_check
from .ambiguity_llm import InvalidProviderResponse, ProviderNotConfigured, ProviderRequestFailed, generate_study_flashcards
from .ambiguity import analyze_ambiguity, resolve_ambiguity
from .ambiguity_service import AmbiguityResult, analyze_meaning, rewrite_sentence, SentenceRewriteResult
from .realtime import hub as chat_hub
from .email_service import send_action_email, consume_token, set_verified, is_verified

Base.metadata.create_all(bind=engine)
app = FastAPI(title="ClarifAI API", version="1.0.0")
frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
frontend_index = frontend_dist / "index.html"
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

@app.on_event("startup")
async def startup_services(): await chat_hub.startup()

@app.on_event("shutdown")
async def shutdown_services(): await chat_hub.shutdown()

@app.get("/api/system/feature-status")
def feature_status():
    import importlib.util
    return {"redis_configured": bool(settings.redis_url), "redis_connected": bool(chat_hub.redis),
        "llm_configured": bool(settings.llm_api_key), "smtp_configured": bool(settings.smtp_host and settings.smtp_from),
        "multilingual_embeddings_package_installed": importlib.util.find_spec("sentence_transformers") is not None,
        "email_verification_required": settings.require_email_verification,
        "notes": ["Redis connection is initialized at application startup.",
                  "Model weights may still need to be downloaded on first use."]}

@app.get("/")
def root():
    if frontend_index.is_file():
        return FileResponse(frontend_index)
    return {"name": "ClarifAI API", "status": "running", "docs": "/docs"}

@app.get("/api/users/search")
def search_users(q: str, db: Session = Depends(get_db),
                 user: User = Depends(current_user)):
    q = q.strip()
    if len(q) < 2:
        return []

    users = db.query(User).filter(
        User.id != user.id,
        (User.name.ilike(f"%{q}%")) |
        (User.email.ilike(f"%{q}%"))
    ).limit(20).all()

    return [
        {"id": u.id, "name": u.name, "email": u.email}
        for u in users
    ]

@app.post("/api/auth/register")
def register(data: RegisterIn, db: Session = Depends(get_db)):
    if settings.require_email_verification and (not settings.smtp_host or not settings.smtp_from):
        raise HTTPException(503, "Email verification is required but SMTP is not configured")
    email = data.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(409, "An account with this email already exists")
    user = User(name=data.name.strip(), email=email, password_hash=hash_password(data.password))
    db.add(user); db.commit(); db.refresh(user)
    email_sent, _ = send_action_email(db, user, "verify")
    return {"access_token": None if settings.require_email_verification else create_token(user.id), "token_type": "bearer", "email_verification_sent": email_sent, "email_verification_required": settings.require_email_verification, "user": {
        "id": user.id, "name": user.name, "email": user.email,
        "preferred_language": user.preferred_language, "explanation_style": user.explanation_style,
        "fl_opt_in": user.fl_opt_in}}

@app.post("/api/auth/login")
def login(data: LoginIn, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == data.email.lower()).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Incorrect email or password")
    if settings.require_email_verification and not is_verified(db, user):
        raise HTTPException(403, "Please verify your email before logging in")
    return {"access_token": create_token(user.id), "token_type": "bearer", "user": {
        "id": user.id, "name": user.name, "email": user.email,
        "preferred_language": user.preferred_language, "explanation_style": user.explanation_style,
        "fl_opt_in": user.fl_opt_in}}

@app.get("/api/auth/verify-email")
def verify_email(token: str, db: Session = Depends(get_db)):
    user = consume_token(db, token, "verify")
    if not user: raise HTTPException(400, "Verification link is invalid or expired")
    set_verified(db, user)
    return {"verified": True, "message": "Email verified successfully. You can return to ClarifAI."}

@app.post("/api/auth/resend-verification")
async def resend_verification(data: dict, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == str(data.get("email", "")).lower()).first()
    if not user: return {"ok": True, "message": "If the account exists, a verification email will be sent."}
    if is_verified(db, user): return {"ok": True, "message": "Email is already verified."}
    sent, _ = await run_in_threadpool(send_action_email, db, user, "verify")
    return {"ok": True, "email_sent": sent, "message": "If email delivery is configured, a verification link has been sent."}

@app.post("/api/auth/forgot-password")
async def forgot_password(data: dict, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == str(data.get("email", "")).lower()).first()
    if user:
        await run_in_threadpool(send_action_email, db, user, "reset")
    return {"ok": True, "message": "If the account exists, password reset instructions will be sent."}

@app.post("/api/auth/reset-password")
def reset_password(data: dict, db: Session = Depends(get_db)):
    token = str(data.get("token", "")); password = str(data.get("new_password", ""))
    if len(password) < 8 or len(password) > 128: raise HTTPException(400, "Password must be 8–128 characters")
    user = consume_token(db, token, "reset")
    if not user: raise HTTPException(400, "Reset link is invalid or expired")
    user.password_hash = hash_password(password); db.commit()
    return {"ok": True, "message": "Password reset successfully. Please log in again."}

@app.get("/api/me")
def me(user: User = Depends(current_user)):
    return {"id": user.id, "name": user.name, "email": user.email,
            "preferred_language": user.preferred_language,
            "explanation_style": user.explanation_style, "fl_opt_in": user.fl_opt_in}

@app.patch("/api/me/preferences")
def preferences(data: PreferenceIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    for key, value in data.model_dump(exclude_none=True).items():
        setattr(user, key, value)
    db.commit()
    return {"ok": True, "preferred_language": user.preferred_language,
            "explanation_style": user.explanation_style, "fl_opt_in": user.fl_opt_in}

@app.post("/api/chats")
def create_chat(data: ConversationIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    chat = Conversation(user_id=user.id, title=data.title[:200])
    db.add(chat); db.commit(); db.refresh(chat)
    return {"id": chat.id, "title": chat.title, "created_at": chat.created_at}

@app.get("/api/chats")
def list_chats(db: Session = Depends(get_db), user: User = Depends(current_user)):
    chats = db.query(Conversation).filter_by(user_id=user.id).order_by(Conversation.created_at.desc()).all()
    return [{"id": c.id, "title": c.title, "created_at": c.created_at,
             "message_count": len(c.messages)} for c in chats]

def owned_chat(chat_id: int, db: Session, user: User):
    chat = db.query(Conversation).filter_by(id=chat_id, user_id=user.id).first()
    if not chat: raise HTTPException(404, "Conversation not found")
    return chat

@app.get("/api/chats/{chat_id}/messages")
def get_messages(chat_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    chat = owned_chat(chat_id, db, user)
    return [{"id": m.id, "sender": m.sender, "content": m.content, "created_at": m.created_at}
            for m in sorted(chat.messages, key=lambda x: x.created_at)]

@app.post("/api/chats/{chat_id}/messages")
def send_message(chat_id: int, data: MessageIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    owned_chat(chat_id, db, user)
    raise HTTPException(403, "Use the analysis and confirmation workflow to send messages.")


def _normal_chat_context(chat_id, db):
    rows = db.query(Message).filter_by(
        conversation_id=chat_id, sender="user"
    ).order_by(Message.created_at.desc()).limit(5).all()
    return [message.content[-1500:] for message in reversed(rows)]


def _direct_chat_context(chat_id, db, user_id, allow_external_provider):
    query = db.query(DirectMessage).filter_by(conversation_id=chat_id)
    if allow_external_provider:
        query = query.filter_by(sender_id=user_id)
    rows = query.order_by(DirectMessage.created_at.desc()).limit(5).all()
    return [message.content[-1500:] for message in reversed(rows)]


@app.post("/api/chats/{chat_id}/analysis", response_model=AmbiguityResult)
async def analyze_normal_chat_draft(
    chat_id: int,
    data: ChatAnalysisIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    owned_chat(chat_id, db, user)
    return await analyze_meaning(
        data.content,
        conversation_context=_normal_chat_context(chat_id, db) if data.use_conversation_context else [],
        allow_external_provider=data.allow_external_provider,
    )


@app.post("/api/chats/{chat_id}/analyze")
async def review_normal_chat_draft(
    chat_id: int,
    data: ChatAnalysisIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    owned_chat(chat_id, db, user)
    now = datetime.utcnow()
    db.query(PendingChatMessage).filter(
        PendingChatMessage.user_id == user.id,
        PendingChatMessage.expires_at < now,
    ).delete(synchronize_session=False)
    context = _normal_chat_context(chat_id, db) if data.use_conversation_context else []
    analysis = await analyze_meaning(
        data.content,
        conversation_context=context,
        allow_external_provider=data.allow_external_provider,
    )
    pending = PendingChatMessage(
        token=secrets.token_urlsafe(32),
        conversation_id=chat_id,
        user_id=user.id,
        original_content=data.content,
        expires_at=now + timedelta(minutes=10),
        used=False,
    )
    db.add(pending)
    db.commit()
    return {
        "review_token": pending.token,
        "original_content": data.content,
        "analysis": analysis,
        "expires_in_seconds": 600,
    }


def _pending_chat_review(db, chat_id, user_id, token):
    pending = db.query(PendingChatMessage).filter_by(
        token=token,
        conversation_id=chat_id,
        user_id=user_id,
        used=False,
    ).first()
    if not pending or pending.expires_at < datetime.utcnow():
        raise HTTPException(400, "Review expired. Please analyze your message again.")
    return pending


@app.post("/api/chats/{chat_id}/rewrite", response_model=SentenceRewriteResult)
async def rewrite_normal_chat_draft(
    chat_id: int,
    data: ChatRewriteIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    owned_chat(chat_id, db, user)
    pending = _pending_chat_review(db, chat_id, user.id, data.review_token)
    return await rewrite_sentence(
        pending.original_content,
        data.text_span,
        data.selected_meaning,
        conversation_context=(
            _normal_chat_context(chat_id, db) if data.use_conversation_context else []
        ),
        desired_tone=data.desired_tone,
        allow_external_provider=data.allow_external_provider,
    )


@app.post("/api/chats/{chat_id}/confirm")
async def confirm_normal_chat_message(
    chat_id: int,
    data: ChatConfirmIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    chat = owned_chat(chat_id, db, user)
    pending = _pending_chat_review(db, chat_id, user.id, data.confirmation_token)
    content = data.content.strip()
    pending.used = True
    pending.original_content = ""
    message = Message(conversation_id=chat.id, sender="user", content=content)
    db.add(message)
    if chat.title == "New conversation":
        chat.title = content[:45]
    db.commit()
    db.refresh(message)
    result = {
        "id": message.id,
        "sender": message.sender,
        "content": message.content,
        "created_at": message.created_at.isoformat(),
    }
    await chat_hub.broadcast(chat_id, {"type": "message", **result})
    return result


@app.post("/api/chats/{chat_id}/cancel")
def cancel_normal_chat_review(
    chat_id: int,
    data: ChatCancelIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    owned_chat(chat_id, db, user)
    pending = db.query(PendingChatMessage).filter_by(
        token=data.review_token,
        conversation_id=chat_id,
        user_id=user.id,
        used=False,
    ).first()
    if pending:
        db.delete(pending)
        db.commit()
    return {"cancelled": True}

@app.post("/api/ai/analyze")
async def ai_analyze(data: MessageIn, user: User = Depends(current_user)):
    result = analyze_ambiguity(data.content)
    if user.preferred_language and user.preferred_language.lower() not in ("english", "en"):
        from .advanced_ai import translate_analysis_result
        result = await translate_analysis_result(result, user.preferred_language)
    return result


@app.post("/api/ambiguity/analyze")
async def ambiguity_analyze(data: AmbiguityAnalyzeIn, user: User = Depends(current_user)):
    result = analyze_ambiguity(
        data.sentence,
        conversation_context=data.conversation_context
    )
    if data.language and data.language.lower() not in ("english", "en"):
        from .advanced_ai import translate_analysis_result
        result = await translate_analysis_result(result, data.language)
    return result


@app.post("/api/meaning-radar/analyze", response_model=AmbiguityResult)
async def meaning_radar_analyze(data: MeaningRadarAnalyzeIn, user: User = Depends(current_user)):
    return await analyze_meaning(
        data.sentence,
        allow_external_provider=data.allow_external_provider,
    )


@app.post("/api/meaning-radar/rewrite", response_model=SentenceRewriteResult)
async def meaning_radar_rewrite(
    data: MeaningRadarRewriteIn,
    user: User = Depends(current_user),
):
    return await rewrite_sentence(
        data.sentence,
        data.text_span,
        data.selected_meaning,
        desired_tone=data.desired_tone,
        allow_external_provider=data.allow_external_provider,
    )


def _anonymize_correction_text(text):
    import re
    text = re.sub(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", "[EMAIL]", text, flags=re.I)
    text = re.sub(r"\b(?:https?://|www\.)\S+\b", "[URL]", text, flags=re.I)
    text = re.sub(r"(?<!\w)(?:\+?\d[\d(). -]{7,}\d)(?!\w)", "[PHONE]", text)
    return text.strip()


@app.post("/api/meaning-radar/corrections")
def save_ambiguity_correction(
    data: AmbiguityCorrectionIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    if not data.consent_to_store or not data.confirm_anonymized:
        raise HTTPException(400, "Explicit storage consent and anonymization confirmation are required")
    correction = AmbiguityCorrection(
        sentence=_anonymize_correction_text(data.sentence),
        intended_interpretation=_anonymize_correction_text(data.intended_interpretation),
        ambiguity_type=data.ambiguity_type,
        approved=True,
    )
    db.add(correction)
    db.commit()
    return {"saved": True, "message": "Anonymized correction saved for reviewed training export."}


@app.get("/api/meaning-radar/corrections/export")
def export_ambiguity_corrections(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    corrections = db.query(AmbiguityCorrection).filter_by(approved=True).order_by(
        AmbiguityCorrection.id
    ).all()
    examples = [
        {
            "sentence": item.sentence,
            "intended_interpretation": item.intended_interpretation,
            "ambiguity_type": item.ambiguity_type,
            "label": 1,
        }
        for item in corrections
    ]
    content = "\n".join(json.dumps(item, ensure_ascii=False) for item in examples)
    if content:
        content += "\n"
    return Response(
        content=content,
        media_type="application/x-ndjson",
        headers={"Content-Disposition": 'attachment; filename="ambiguity-corrections.jsonl"'},
    )


@app.post("/api/ambiguity/resolve")
def ambiguity_resolve(data: AmbiguityResolveIn, user: User = Depends(current_user)):
    try:
        return resolve_ambiguity(
            data.original_sentence,
            data.selected_ambiguity,
            data.selected_interpretation
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))

@app.post("/api/ai/semantic-check")
def check_semantics(data: dict, user: User = Depends(current_user)):
    original, rewritten = data.get("original", ""), data.get("rewritten", "")
    if not original or not rewritten: raise HTTPException(400, "original and rewritten are required")
    return semantic_check(original, rewritten)

@app.post("/api/intents")
def save_intent(data: IntentIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    item = IntentPassport(user_id=user.id, original_text=data.original_text,
        intended_meaning=data.intended_meaning, structured_data=json.dumps(data.structured_data),
        approved=data.approved)
    db.add(item); db.commit(); db.refresh(item)
    return {"id": item.id, "original_text": item.original_text,
            "intended_meaning": item.intended_meaning, "structured_data": data.structured_data,
            "approved": item.approved}

@app.get("/api/intents")
def intents(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(IntentPassport).filter_by(user_id=user.id).order_by(IntentPassport.created_at.desc()).all()
    return [{"id": x.id, "original_text": x.original_text, "intended_meaning": x.intended_meaning,
             "structured_data": json.loads(x.structured_data or "{}"), "approved": x.approved}
            for x in rows]


STUDY_QUESTIONS = [
    {"id": 1, "category": "Ambiguity Identification", "question": "What is unclear in 'Meet me there later'?",
     "options": ["The place and time are unspecified", "The speaker is unspecified", "Nothing is unclear"], "answer": 0,
     "explanation": "'There' needs a known place and 'later' needs a clearer time."},
    {"id": 2, "category": "Meaning Interpretation", "question": "Which word can have multiple meanings?",
     "options": ["Chair", "Bank", "Blue"], "answer": 1,
     "explanation": "'Bank' may mean a financial institution or the side of a river."},
    {"id": 3, "category": "Semantic Preservation", "question": "Original: 'Do not submit before Friday.' Which rewrite preserves the restriction?",
     "options": ["Submit before Friday", "Please wait until Friday or later to submit", "Submit any time"],
     "answer": 1, "explanation": "The rewrite preserves the restriction against submitting before Friday."},
    {"id": 4, "category": "Ambiguity Identification", "question": "What are two readings of 'I saw her duck'?",
     "options": ["I saw her lower her head, or I saw a duck belonging to her", "I saw her call someone, or I saw her leave", "It has only one reading"],
     "answer": 0, "explanation": "'Duck' can be a bird or an action, and 'her duck' can be parsed differently."},
    {"id": 5, "category": "Reference Resolution", "question": "Why can 'John told Mark that he was late' be unclear?",
     "options": ["The time is missing", "'He' could refer to John or Mark", "The action is missing"],
     "answer": 1, "explanation": "The pronoun 'he' has two possible people it could refer to."},
    {"id": 6, "category": "Ambiguity Identification", "question": "In 'She watched the man with a telescope', what could 'with a telescope' describe?",
     "options": ["The way she watched, or something the man had", "The time she watched", "Only the telescope's owner"],
     "answer": 0, "explanation": "The phrase can describe the instrument used to watch or the man's possession."},
    {"id": 7, "category": "Meaning Interpretation", "question": "What is ambiguous about 'old men and women'?",
     "options": ["Whether the women are also old", "Whether the men are people", "Whether there is more than one woman"],
     "answer": 0, "explanation": "The adjective 'old' may apply to both groups or only to the men."},
    {"id": 8, "category": "Ambiguity Identification", "question": "Why can 'The chicken is ready to eat' have two readings?",
     "options": ["The chicken may be ready for someone to eat, or ready to eat food", "The chicken's location is unclear", "It has no ambiguity"],
     "answer": 0, "explanation": "The chicken may be the food being eaten or the one doing the eating."},
    {"id": 9, "category": "Semantic Preservation", "question": "Which rewrite best preserves 'Only Maya reviewed every draft'?",
     "options": ["Maya reviewed every draft, and no one else did", "Maya reviewed one draft", "Everyone reviewed every draft"],
     "answer": 0, "explanation": "The rewrite preserves both 'only Maya' and 'every draft'."},
    {"id": 10, "category": "Semantic Preservation", "question": "Which rewrite preserves 'Do not share the document outside the team'?",
     "options": ["Share it with anyone", "Keep it within the team; do not share it elsewhere", "Do not read the document"],
     "answer": 1, "explanation": "The rewrite keeps the original restriction on sharing."},
]


@app.get("/api/study/questions")
def study_questions(user: User = Depends(current_user)):
    return [
        {**question, "options": list(question["options"])}
        for question in STUDY_QUESTIONS
    ]


@app.post("/api/study/quiz")
def generate_study_quiz(data: StudyQuizIn, user: User = Depends(current_user)):
    eligible = [
        question for question in STUDY_QUESTIONS
        if not data.category or question["category"] == data.category
    ]
    if data.count > len(eligible):
        raise HTTPException(400, "Not enough questions in the selected category")

    rng = random.SystemRandom()
    questions = rng.sample(eligible, data.count)
    randomized = []
    for question in questions:
        item = {**question, "options": list(question["options"])}
        correct_option = item["options"][item["answer"]]
        rng.shuffle(item["options"])
        item["answer"] = item["options"].index(correct_option)
        randomized.append(item)
    return {
        "category": data.category or "Mixed practice",
        "questions": randomized,
    }


@app.post("/api/study/flashcards")
async def study_flashcards(data: StudyFlashcardsIn, user: User = Depends(current_user)):
    try:
        provider, cards = await generate_study_flashcards(
            data.content,
            data.count,
            allow_external_provider=data.allow_external_provider,
        )
    except ProviderNotConfigured as exc:
        raise HTTPException(
            503,
            "No permitted AI provider is configured. Enable external AI consent or configure a local provider.",
        ) from exc
    except (InvalidProviderResponse, ProviderRequestFailed) as exc:
        raise HTTPException(502, "The configured AI provider could not generate valid flashcards.") from exc
    return {"provider": provider, "flashcards": cards}

@app.post("/api/study/results")
def study_result(data: StudyAnswerIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if data.total < 1 or data.score < 0 or data.score > data.total:
        raise HTTPException(400, "Invalid score")
    row = StudyResult(user_id=user.id, category=data.category, score=data.score, total=data.total)
    db.add(row); db.commit()
    return {"saved": True}

@app.get("/api/study/progress")
def study_progress(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(StudyResult).filter_by(user_id=user.id).order_by(
        StudyResult.created_at.asc(), StudyResult.id.asc()
    ).all()
    total = sum(x.total for x in rows); score = sum(x.score for x in rows)
    today = datetime.utcnow().date()
    daily = {}
    for offset in range(6, -1, -1):
        day = today - timedelta(days=offset)
        daily[day.isoformat()] = {"questions": 0, "correct": 0}
    categories = {}
    for row in rows:
        if row.created_at:
            day_key = row.created_at.date().isoformat()
            if day_key in daily:
                daily[day_key]["questions"] += row.total
                daily[day_key]["correct"] += row.score
        summary = categories.setdefault(
            row.category,
            {"attempts": 0, "questions_answered": 0, "correct": 0},
        )
        summary["attempts"] += 1
        summary["questions_answered"] += row.total
        summary["correct"] += row.score

    trend = [
        {
            "date": day,
            "questions": values["questions"],
            "correct": values["correct"],
            "accuracy": round(values["correct"] / values["questions"] * 100, 1)
            if values["questions"] else 0,
        }
        for day, values in daily.items()
    ]
    category_summary = [
        {
            "category": category,
            **values,
            "accuracy": round(values["correct"] / values["questions_answered"] * 100, 1)
            if values["questions_answered"] else 0,
        }
        for category, values in sorted(categories.items())
    ]
    recent_attempts = [
        {
            "category": row.category,
            "score": row.score,
            "total": row.total,
            "accuracy": round(row.score / row.total * 100, 1) if row.total else 0,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in reversed(rows[-8:])
    ]
    return {"attempts": len(rows), "questions_answered": total, "correct": score,
            "accuracy": round(score / total * 100, 1) if total else 0,
            "trend": trend, "categories": category_summary,
            "recent_attempts": recent_attempts}

@app.post("/api/documents")
async def upload_document(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    filename = file.filename or "document.pdf"

    if not filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Only PDF files are supported")

    content = await file.read()

    if not content:
        raise HTTPException(400, "The uploaded file is empty")

    if len(content) > 12 * 1024 * 1024:
        raise HTTPException(413, "PDF must be smaller than 12 MB")

    try:
        with fitz.open(stream=content, filetype="pdf") as pdf:
            page_count = len(pdf)
            pages = [
                f"[Page {i + 1}] {page.get_text('text').strip()}"
                for i, page in enumerate(pdf)
            ]
            extracted = "\n\n".join(pages).strip()

    except Exception:
        raise HTTPException(400, "Could not read this PDF. Please upload a valid PDF.")

    if not extracted:
        raise HTTPException(
            422,
            "No selectable text was found. This may be a scanned PDF. OCR support is not enabled yet."
        )

    row = UserDocument(
        user_id=user.id,
        filename=filename[:255],
        extracted_text=extracted
    )

    db.add(row)
    db.commit()
    db.refresh(row)

    return {
        "id": row.id,
        "filename": row.filename,
        "pages": page_count,
        "characters": len(extracted),
        "preview": extracted[:1500],
        "notice": "Text extracted successfully. Answers should be grounded in document evidence."
    }

@app.get("/api/documents")
def documents(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(UserDocument).filter_by(user_id=user.id).order_by(UserDocument.created_at.desc()).all()
    return [{"id": x.id, "filename": x.filename, "characters": len(x.extracted_text)} for x in rows]

@app.post("/api/documents/{doc_id}/ask")
def ask_document(doc_id: int, data: MessageIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    doc = db.query(UserDocument).filter_by(id=doc_id, user_id=user.id).first()
    if not doc: raise HTTPException(404, "Document not found")
    query = data.content.lower()
    sentences = [s.strip() for s in doc.extracted_text.replace("\n", " ").split(".") if s.strip()]
    terms = [t for t in query.split() if len(t) > 3]
    ranked = sorted(sentences, key=lambda s: sum(t in s.lower() for t in terms), reverse=True)
    passages = [p for p in ranked[:3] if any(t in p.lower() for t in terms)]
    if not passages:
        return {"answer": "I could not find supporting information for this question in the uploaded document.",
                "citations": [], "grounded": False}
    return {"answer": "Relevant passages found in your document:\n" + "\n".join(passages),
            "citations": ["Page marker is included in extracted passage where available."],
            "grounded": True, "notice": "Extractive retrieval MVP; no unsupported answer generation."}

@app.post("/api/feedback")
def feedback(data: FeedbackIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    row = Feedback(user_id=user.id, feature=data.feature, accepted=data.accepted)
    db.add(row); db.commit()
    return {"saved": True}

@app.get("/api/adaptive/summary")
def adaptive_summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.query(Feedback).filter_by(user_id=user.id).all()
    accepted = sum(1 for x in rows if x.accepted)
    return {"feedback_count": len(rows), "accepted": accepted,
            "suggestion": "Your preferences will become more useful as you provide feedback.",
            "reason": "Based only on your recorded accept/reject feedback."}

@app.post("/api/federated/consent")
def fl_consent(data: dict, db: Session = Depends(get_db), user: User = Depends(current_user)):
    user.fl_opt_in = bool(data.get("opt_in", False))
    db.commit()
    return {"opt_in": user.fl_opt_in}

@app.post("/api/federated/simulate-round")
def fl_round(user: User = Depends(current_user)):
    if not user.fl_opt_in: raise HTTPException(403, "Opt in before participating")
    return {"status": "simulation_completed", "round": 1, "clients": 3,
            "aggregation": "FedAvg demonstration", "global_model_version": "demo-1",
            "privacy_notice": "This endpoint simulates aggregation metadata only. It does not train a real model or provide secure aggregation."}


# Redis-backed WebSocket fan-out is configured through REDIS_URL.

@app.websocket("/ws/chats/{chat_id}")
async def chat_socket(websocket: WebSocket, chat_id: int, token: str):
    db=SessionLocal()
    user=user_from_token(token,db)
    chat=db.query(Conversation).filter_by(id=chat_id,user_id=user.id).first() if user else None
    if not chat:
        await websocket.close(code=1008); db.close(); return
    await chat_hub.connect(chat_id,websocket)
    try:
        while True:
            await websocket.receive_text()
            await websocket.send_json({
                "type": "error",
                "detail": "Please use the message analysis and confirmation process to send messages.",
            })
    except WebSocketDisconnect:
        await chat_hub.disconnect(chat_id,websocket)
    finally:
        db.close()


@app.websocket("/ws/direct-chats/{chat_id}")
async def direct_chat_socket(websocket: WebSocket, chat_id: int, token: str):
    db = SessionLocal()
    user = user_from_token(token, db)

    chat = None
    if user:
        chat = db.query(DirectConversation).filter(
            DirectConversation.id == chat_id,
            (DirectConversation.user_one_id == user.id) |
            (DirectConversation.user_two_id == user.id)
        ).first()

    if not chat:
        await websocket.close(code=1008)
        db.close()
        return

    room = f"direct:{chat_id}"
    await chat_hub.connect(room, websocket)

    try:
        while True:
            await websocket.receive_text()
            await websocket.send_json({
                "type": "error",
                "detail": "Please use the clarification and confirmation process to send messages."
            })

    except WebSocketDisconnect:
        await chat_hub.disconnect(room, websocket)
    finally:
        db.close()

@app.post("/api/semantic/embed")
def semantic_embed(data: dict, user: User = Depends(current_user)):
    texts=data.get("texts",[])
    if not isinstance(texts,list) or not texts or len(texts)>32 or not all(isinstance(x,str) and x.strip() for x in texts):
        raise HTTPException(400,"texts must be a non-empty list of up to 32 strings")
    try:
        from .semantic import embed_texts
        return {"model":"sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2","embeddings":embed_texts(texts)}
    except ImportError:
        raise HTTPException(503,"Install backend/requirements-ai.txt for embeddings")
    except Exception as exc:
        raise HTTPException(503,f"Embedding model unavailable: {type(exc).__name__}")

@app.post("/api/semantic/steer")
def semantic_steer(data: dict, user: User = Depends(current_user)):
    try:
        from .semantic import steer_embedding
        return steer_embedding(data.get("original",""),data.get("target",""),float(data.get("alpha",0.5)))
    except ImportError:
        raise HTTPException(503,"Install backend/requirements-ai.txt for embeddings")
    except ValueError as exc:
        raise HTTPException(400,str(exc))
    except Exception as exc:
        raise HTTPException(503,f"Embedding model unavailable: {type(exc).__name__}")

def split_pdf_pages(text, chunk_chars=900, overlap=120):
    out=[]
    for block in text.split("[Page "):
        if not block.strip(): continue
        try: page=int(block.split("]",1)[0]); body=block.split("]",1)[1].strip()
        except Exception: continue
        start=0
        while start<len(body):
            part=body[start:start+chunk_chars].strip()
            if part: out.append((page,part))
            start += max(1,chunk_chars-overlap)
    return out

@app.post("/api/documents/{doc_id}/index")
def index_document(doc_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    doc=db.query(UserDocument).filter_by(id=doc_id,user_id=user.id).first()
    if not doc: raise HTTPException(404,"Document not found")
    db.query(DocumentChunk).filter_by(document_id=doc.id,user_id=user.id).delete()
    chunks=split_pdf_pages(doc.extracted_text)
    try:
        from .semantic import embed_texts
        vectors=embed_texts([x[1] for x in chunks]); method="sentence-transformers"
    except ImportError:
        vectors=[[] for _ in chunks]; method="lexical-fallback"
    for i,((page,txt),vec) in enumerate(zip(chunks,vectors)):
        db.add(DocumentChunk(document_id=doc.id,user_id=user.id,page_number=page,
            chunk_index=i,text=txt,embedding_json=json.dumps(vec)))
    db.commit()
    return {"document_id":doc.id,"chunks_indexed":len(chunks),"embedding_method":method}

@app.post("/api/documents/{doc_id}/rag")
async def rag_question(doc_id: int, data: MessageIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    doc=db.query(UserDocument).filter_by(id=doc_id,user_id=user.id).first()
    if not doc: raise HTTPException(404,"Document not found")
    chunks=db.query(DocumentChunk).filter_by(document_id=doc.id,user_id=user.id).all()
    if not chunks: raise HTTPException(409,"Index this document first")
    ranked=[]
    try:
        from .semantic import embed_texts,cosine
        qvec=embed_texts([data.content])[0]
        for c in chunks: ranked.append((cosine(qvec,json.loads(c.embedding_json or "[]")),c))
        method="semantic"
    except ImportError:
        terms=[x.lower() for x in data.content.split() if len(x)>2]
        for c in chunks: ranked.append((sum(t in c.text.lower() for t in terms)/max(1,len(terms)),c))
        method="lexical-fallback"
    top=sorted(ranked,key=lambda x:x[0],reverse=True)[:4]
    passages=[{"page":c.page_number,"chunk":c.chunk_index,"score":round(float(score),4),"text":c.text}
              for score,c in top if score>0]
    from .advanced_ai import generate_grounded_answer, multilingual_response
    generated = await generate_grounded_answer(data.content, passages, user.preferred_language)
    translated = await multilingual_response(generated["answer"], user.preferred_language)
    return {"question":data.content,"retrieval_method":method,"generation_method":generated["method"],
        "passages":passages,"answer":translated["text"],"answer_language":translated["language"],
        "grounded":bool(passages),"citations":[{"page":x["page"],"chunk":x["chunk"]} for x in passages],
        "notice":generated.get("warning") or translated.get("warning") or "Answer is constrained to retrieved document evidence."}

@app.get("/api/evaluation/summary")
def evaluation_summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    attempts=db.query(StudyResult).filter_by(user_id=user.id).all()
    feedback=db.query(Feedback).filter_by(user_id=user.id).all()
    total=sum(x.total for x in attempts); correct=sum(x.score for x in attempts)
    return {"study_attempts":len(attempts),"study_questions":total,"study_correct":correct,
        "study_accuracy_percent":round(correct/total*100,2) if total else None,
        "feedback_events":len(feedback),"accepted_suggestions":sum(1 for x in feedback if x.accepted),
        "note":"Account activity metrics only; not scientific model-quality benchmarks."}


@app.post("/api/ai/semantic-validate")
def semantic_validate(data: dict, user: User = Depends(current_user)):
    from .advanced_ai import semantic_validation
    try: return semantic_validation(str(data.get("original","")),str(data.get("candidate","")),str(data.get("language","English")))
    except ValueError as exc: raise HTTPException(400,str(exc))
    except ImportError: raise HTTPException(503,"Install backend/requirements-ai.txt to enable multilingual validation")
    except RuntimeError as exc: raise HTTPException(503,str(exc))
    except Exception as exc: raise HTTPException(503,f"Multilingual model unavailable: {type(exc).__name__}")

@app.post("/api/ai/translate")
async def translate_text(data: dict, user: User = Depends(current_user)):
    from .advanced_ai import multilingual_response
    target=str(data.get("target_language") or user.preferred_language)
    if not data.get("text"): raise HTTPException(400,"text is required")
    return await multilingual_response(str(data["text"]),target)

@app.post("/api/federated/secure-dp-demo")
def secure_dp_demo(user: User = Depends(current_user)):
    if not user.fl_opt_in: raise HTTPException(403,"Opt in before participating")
    from federated.privacy import demo_round
    return demo_round()

def get_direct_chat(db: Session, chat_id: int, user_id: int):
    chat = db.query(DirectConversation).filter(
        DirectConversation.id == chat_id,
        (DirectConversation.user_one_id == user_id) |
        (DirectConversation.user_two_id == user_id)
    ).first()

    if not chat:
        raise HTTPException(404, "Private conversation not found")

    return chat


@app.get("/api/direct-chats")
def list_direct_chats(
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    chats = db.query(DirectConversation).filter(
        (DirectConversation.user_one_id == user.id) |
        (DirectConversation.user_two_id == user.id)
    ).all()

    result = []

    for chat in chats:
        other_id = (
            chat.user_two_id if chat.user_one_id == user.id
            else chat.user_one_id
        )
        other = db.get(User, other_id)

        last_message = db.query(DirectMessage).filter_by(
            conversation_id=chat.id
        ).order_by(DirectMessage.created_at.desc()).first()

        result.append({
            "id": chat.id,
            "user": {
                "id": other.id,
                "name": other.name,
                "email": other.email
            },
            "last_message": last_message.content if last_message else None,
            "created_at": chat.created_at.isoformat()
        })

    return result


@app.post("/api/direct-chats")
def create_direct_chat(
    data: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    try:
        target_id = int(data.get("target_user_id", 0))
    except (ValueError, TypeError):
        raise HTTPException(400, "Invalid target user ID")

    if target_id == user.id:
        raise HTTPException(400, "You cannot chat with yourself")

    target = db.get(User, target_id)
    if not target:
        raise HTTPException(404, "User not found")

    first_id, second_id = sorted([user.id, target_id])

    chat = db.query(DirectConversation).filter_by(
        user_one_id=first_id,
        user_two_id=second_id
    ).first()

    if not chat:
        chat = DirectConversation(
            user_one_id=first_id,
            user_two_id=second_id
        )
        db.add(chat)
        db.commit()
        db.refresh(chat)

    return {
        "id": chat.id,
        "user": {
            "id": target.id,
            "name": target.name,
            "email": target.email
        }
    }


@app.get("/api/direct-chats/{chat_id}/messages")
def get_direct_messages(
    chat_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    get_direct_chat(db, chat_id, user.id)

    messages = db.query(DirectMessage).filter_by(
        conversation_id=chat_id
    ).order_by(DirectMessage.created_at.asc()).all()

    return [
        {
            "id": m.id,
            "sender_id": m.sender_id,
            "content": m.content,
            "created_at": m.created_at.isoformat()
        }
        for m in messages
    ]


@app.post("/api/direct-chats/{chat_id}/analyze")
async def analyze_direct_message(
    chat_id: int,
    data: ChatAnalysisIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    get_direct_chat(db, chat_id, user.id)

    content = data.content
    now = datetime.utcnow()
    db.query(PendingDirectMessage).filter(
        PendingDirectMessage.sender_id == user.id,
        PendingDirectMessage.expires_at < now,
    ).delete(synchronize_session=False)
    context = _direct_chat_context(
        chat_id, db, user.id, data.allow_external_provider
    ) if data.use_conversation_context else []
    analysis = await analyze_meaning(
        content,
        conversation_context=context,
        allow_external_provider=data.allow_external_provider,
    )

    pending = PendingDirectMessage(
        token=secrets.token_urlsafe(32),
        conversation_id=chat_id,
        sender_id=user.id,
        original_content=content,
        approved_content="",
        expires_at=now + timedelta(minutes=10),
        used=False
    )

    db.add(pending)
    db.commit()

    return {
        "confirmation_token": pending.token,
        "original_content": content,
        "analysis": analysis,
        "expires_in_seconds": 600
    }


@app.post("/api/direct-chats/{chat_id}/analysis", response_model=AmbiguityResult)
async def analyze_direct_draft(
    chat_id: int,
    data: ChatAnalysisIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    get_direct_chat(db, chat_id, user.id)
    context = _direct_chat_context(
        chat_id, db, user.id, data.allow_external_provider
    ) if data.use_conversation_context else []
    return await analyze_meaning(
        data.content,
        conversation_context=context,
        allow_external_provider=data.allow_external_provider,
    )


@app.post("/api/direct-chats/{chat_id}/rewrite", response_model=SentenceRewriteResult)
async def rewrite_direct_draft(
    chat_id: int,
    data: ChatRewriteIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    get_direct_chat(db, chat_id, user.id)
    pending = db.query(PendingDirectMessage).filter_by(
        token=data.review_token,
        conversation_id=chat_id,
        sender_id=user.id,
        used=False,
    ).first()
    if not pending or pending.expires_at < datetime.utcnow():
        raise HTTPException(400, "Review expired. Please analyze your message again.")
    context = _direct_chat_context(
        chat_id, db, user.id, data.allow_external_provider
    ) if data.use_conversation_context else []
    return await rewrite_sentence(
        pending.original_content,
        data.text_span,
        data.selected_meaning,
        conversation_context=context,
        desired_tone=data.desired_tone,
        allow_external_provider=data.allow_external_provider,
    )


@app.post("/api/direct-chats/{chat_id}/cancel")
def cancel_direct_review(
    chat_id: int,
    data: ChatCancelIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    get_direct_chat(db, chat_id, user.id)
    pending = db.query(PendingDirectMessage).filter_by(
        token=data.review_token,
        conversation_id=chat_id,
        sender_id=user.id,
        used=False,
    ).first()
    if pending:
        db.delete(pending)
        db.commit()
    return {"cancelled": True}


@app.post("/api/direct-chats/{chat_id}/confirm")
async def confirm_direct_message(
    chat_id: int,
    data: ChatConfirmIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    get_direct_chat(db, chat_id, user.id)

    pending = db.query(PendingDirectMessage).filter_by(
        token=data.confirmation_token,
        conversation_id=chat_id,
        sender_id=user.id,
        used=False
    ).first()

    if not pending or pending.expires_at < datetime.utcnow():
        raise HTTPException(400, "Confirmation expired. Please analyze your message again.")

    content = data.content.strip()
    pending.approved_content = ""
    pending.original_content = ""
    pending.used = True

    message = DirectMessage(
        conversation_id=chat_id,
        sender_id=user.id,
        content=content
    )

    db.add(message)
    db.commit()
    db.refresh(message)

    await chat_hub.broadcast(f"direct:{chat_id}", {
        "type": "message",
        "id": message.id,
        "sender_id": user.id,
        "sender_name": user.name,
        "content": message.content,
        "created_at": message.created_at.isoformat()
    })

    return {
        "id": message.id,
        "sender_id": message.sender_id,
        "content": message.content,
        "created_at": message.created_at.isoformat()
    }


@app.post("/api/direct-chats/{chat_id}/messages")
def send_direct_message(
    chat_id: int,
    data: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    get_direct_chat(db, chat_id, user.id)
    raise HTTPException(
        403,
        "Direct messages must be analyzed and explicitly confirmed before sending."
    )


if frontend_index.is_file():
    app.mount("/assets", StaticFiles(directory=frontend_dist / "assets"), name="frontend-assets")

    @app.get("/{frontend_path:path}", include_in_schema=False)
    def frontend_routes(frontend_path: str):
        if frontend_path.startswith("api/") or frontend_path.startswith("ws/"):
            raise HTTPException(404, "Not found")
        return FileResponse(frontend_index)