from pydantic import BaseModel, EmailStr, Field, field_validator
from typing import Optional, Any, Literal

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class UserOut(BaseModel):
    id: int
    name: str
    email: str
    preferred_language: str
    explanation_style: str
    fl_opt_in: bool
    class Config:
        from_attributes = True

class ConversationIn(BaseModel):
    title: str = "New conversation"

class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=10000)

class IntentIn(BaseModel):
    original_text: str
    intended_meaning: str
    structured_data: dict[str, Any] = {}
    approved: bool = False

class PreferenceIn(BaseModel):
    preferred_language: Optional[str] = None
    explanation_style: Optional[str] = None
    fl_opt_in: Optional[bool] = None

class FeedbackIn(BaseModel):
    feature: str
    accepted: bool

class StudyAnswerIn(BaseModel):
    category: str
    score: int
    total: int


class StudyQuizIn(BaseModel):
    count: int = Field(default=5, ge=1, le=10)
    category: Optional[str] = Field(default=None, max_length=80)


class StudyFlashcardsIn(BaseModel):
    content: str = Field(min_length=2, max_length=6000)
    count: int = Field(default=6, ge=3, le=12)
    allow_external_provider: bool = False

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value):
        if not value.strip():
            raise ValueError("Study material is required")
        return value.strip()


class AmbiguityAnalyzeIn(BaseModel):
    sentence: str = Field(min_length=1, max_length=10000)
    conversation_context: list[str] = Field(default_factory=list)
    language: str = "English"
    previous_interpretation_selections: list[dict[str, Any]] = Field(default_factory=list)


class AmbiguityResolveIn(BaseModel):
    original_sentence: str = Field(min_length=1, max_length=10000)
    selected_ambiguity: dict[str, Any]
    selected_interpretation: str = Field(min_length=1, max_length=2000)


class MeaningRadarAnalyzeIn(BaseModel):
    sentence: str = Field(min_length=1, max_length=10000)
    allow_external_provider: bool = False

    @field_validator("sentence")
    @classmethod
    def reject_blank_sentence(cls, value):
        if not value.strip():
            raise ValueError("Sentence is required")
        return value.strip()


class ChatAnalysisIn(BaseModel):
    content: str = Field(min_length=1, max_length=10000)
    allow_external_provider: bool = False
    use_conversation_context: bool = True

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value):
        if not value.strip():
            raise ValueError("Message is required")
        return value.strip()


class MeaningRadarRewriteIn(BaseModel):
    sentence: str = Field(min_length=1, max_length=10000)
    text_span: str = Field(min_length=1, max_length=1000)
    selected_meaning: str = Field(min_length=1, max_length=2000)
    desired_tone: str = Field(default="conversational", max_length=100)
    allow_external_provider: bool = False


class ChatRewriteIn(BaseModel):
    review_token: str = Field(min_length=20, max_length=100)
    text_span: str = Field(min_length=1, max_length=1000)
    selected_meaning: str = Field(min_length=1, max_length=2000)
    desired_tone: str = Field(default="conversational", max_length=100)
    allow_external_provider: bool = False
    use_conversation_context: bool = True


class ChatConfirmIn(BaseModel):
    confirmation_token: str = Field(min_length=20, max_length=100)
    content: str = Field(min_length=1, max_length=10000)

    @field_validator("content")
    @classmethod
    def reject_blank_content(cls, value):
        if not value.strip():
            raise ValueError("Message is required")
        return value.strip()


class ChatCancelIn(BaseModel):
    review_token: str = Field(min_length=20, max_length=100)


class AmbiguityCorrectionIn(BaseModel):
    sentence: str = Field(min_length=1, max_length=10000)
    intended_interpretation: str = Field(min_length=1, max_length=2000)
    ambiguity_type: Literal["lexical", "structural", "semantic", "referential", "scope"]
    consent_to_store: bool
    confirm_anonymized: bool
