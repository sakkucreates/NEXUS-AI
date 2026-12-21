
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    conversation_id: str | None = None
    project_id: str | None = None
    mode: str | None = None
    attachment_ids: list[str] = []


class AttachmentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    filename: str
    content_type: str
    file_kind: str
    file_size: int
    image_data_url: str | None = None


class LibraryAttachmentItem(AttachmentItem):
    conversation_id: str
    conversation_title: str
    created_at: datetime


class AttachmentLibraryResponse(BaseModel):
    attachments: list[LibraryAttachmentItem]


class ChatResponse(BaseModel):
    response: str
    conversation_id: str
    attachments: list[AttachmentItem] = []
    assistant_attachments: list[AttachmentItem] = []


class MessageHistoryItem(BaseModel):
    role: str
    content: str
    attachments: list[AttachmentItem] = []


class ChatHistoryResponse(BaseModel):
    conversation_id: str
    messages: list[MessageHistoryItem]


class ConversationListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    created_at: datetime
    project_id: str | None = None
    is_pinned: bool = False
    is_closed: bool = False


class ConversationUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=200)
    project_id: str | None = None
    is_pinned: bool | None = None
    is_closed: bool | None = None


class ConversationListResponse(BaseModel):
    conversations: list[ConversationListItem]