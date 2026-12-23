import base64
import json
import logging
import re
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from sqlalchemy.orm import Session, joinedload

from app.database.dependencies import get_db
from app.database.models import Conversation, Message, MessageAttachment, Project, User
from app.schemas.chat import (
    AttachmentItem,
    AttachmentLibraryResponse,
    ChatHistoryResponse,
    ChatRequest,
    ChatResponse,
    ConversationListItem,
    ConversationListResponse,
    ConversationUpdate,
    LibraryAttachmentItem,
    MessageHistoryItem,
)
from app.services.attachments import (
    MAX_FILES_PER_MESSAGE,
    ProcessedAttachment,
    process_uploaded_file,
)
from app.api.routes.settings import get_or_create_settings
from app.services.auth import get_current_user
from app.services.llm import llm, reasoning_llm, resolve_chat_llm, vision_llm
from app.services.web_search import search_web_context

# Create API router
router = APIRouter()

VALID_MODES = {"think", "web_search", "deep_research", "create_image"}


def _build_human_message(
    text: str,
    attachments: list[MessageAttachment] | list[ProcessedAttachment],
    include_images: bool,
) -> HumanMessage:
    doc_sections: list[str] = []
    image_urls: list[str] = []

    for att in attachments:
        if att.file_kind == "document" and att.extracted_text:
            doc_sections.append(
                f"[Attached Document: {att.filename}]\n{att.extracted_text}"
            )
        elif att.file_kind == "image" and att.image_data_url and include_images:
            # Groq vision models accept PNG/JPEG/WEBP; skip SVG data URLs
            if not att.image_data_url.startswith("data:image/svg+xml"):
                image_urls.append(att.image_data_url)

    combined_text = text
    if doc_sections:
        combined_text = f"{text}\n\n" + "\n\n".join(doc_sections)

    if image_urls:
        blocks: list[dict] = [{"type": "text", "text": combined_text}]
        for url in image_urls:
            blocks.append({"type": "image_url", "image_url": {"url": url}})
        return HumanMessage(content=blocks)

    return HumanMessage(content=combined_text)


def _extract_svg_attachment(raw_response: str) -> tuple[str, ProcessedAttachment | None]:
    match = re.search(r"<svg\b[^>]*>[\s\S]*?</svg>", raw_response, flags=re.IGNORECASE)
    if not match:
        return raw_response, None

    svg_code = match.group(0)
    # Strip any script tags defensively before encoding
    svg_code = re.sub(r"<script\b[^>]*>[\s\S]*?</script>", "", svg_code, flags=re.IGNORECASE)
    if 'xmlns=' not in svg_code[:120]:
        svg_code = svg_code.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)

    svg_bytes = svg_code.encode("utf-8")
    b64 = base64.b64encode(svg_bytes).decode("ascii")
    data_url = f"data:image/svg+xml;base64,{b64}"

    cleaned_text = (raw_response[: match.start()] + raw_response[match.end() :]).strip()
    cleaned_text = re.sub(r"```(?:svg|xml)?\s*```", "", cleaned_text).strip()
    if not cleaned_text:
        cleaned_text = "Here is the generated visual."

    return cleaned_text, ProcessedAttachment(
        filename="generated-visual.svg",
        content_type="image/svg+xml",
        file_kind="image",
        file_size=len(svg_bytes),
        image_data_url=data_url,
    )


def _clone_library_attachments(
    db: Session,
    attachment_ids: list[str],
    user_id: str,
) -> list[ProcessedAttachment]:
    cloned: list[ProcessedAttachment] = []
    for att_id in attachment_ids[:MAX_FILES_PER_MESSAGE]:
        row = (
            db.query(MessageAttachment, Conversation)
            .join(Message, MessageAttachment.message_id == Message.id)
            .join(Conversation, Message.conversation_id == Conversation.id)
            .filter(
                MessageAttachment.id == att_id,
                Conversation.user_id == user_id,
            )
            .first()
        )
        if row is None:
            raise HTTPException(
                status_code=404,
                detail=f"Library attachment not found: {att_id}",
            )
        existing = row[0]
        cloned.append(
            ProcessedAttachment(
                filename=existing.filename,
                content_type=existing.content_type,
                file_kind=existing.file_kind,  # type: ignore[arg-type]
                file_size=existing.file_size,
                extracted_text=existing.extracted_text,
                image_data_url=existing.image_data_url,
            )
        )
    return cloned


def _derive_fast_title(
    user_text: str,
    reply_text: str,
    attachments: list[ProcessedAttachment],
) -> str:
    """Build a concise conversation title immediately without an extra LLM call."""
    generic_prompts = {"please analyze the attached file(s).", ""}
    cleaned_user = " ".join(user_text.split()).strip()
    if cleaned_user.lower() not in generic_prompts and len(cleaned_user.split()) >= 2:
        words = [w.strip(".,!?:;\"'") for w in cleaned_user.split()[:6]]
        candidate = " ".join(w for w in words if w)
        if candidate:
            return candidate

    for line in reply_text.splitlines():
        stripped = re.sub(r"^[#>*`\-\d.\s]+", "", line).replace("**", "").strip()
        if stripped:
            words = stripped.split()[:6]
            return " ".join(words)

    if attachments:
        return attachments[0].filename[:48]
    return "New Chat"


def _execute_chat_turn(
    db: Session,
    current_user: User,
    user_text: str,
    conversation_id: str | None,
    project_id: str | None,
    processed_attachments: list[ProcessedAttachment],
    mode: str | None = None,
) -> ChatResponse:
    if mode is not None and mode not in VALID_MODES:
        raise HTTPException(status_code=400, detail=f"Unsupported mode: {mode}")

    try:
        is_new_conversation = False

        if conversation_id:
            conversation = db.get(Conversation, conversation_id)
            if conversation is None or conversation.user_id != current_user.id:
                raise HTTPException(status_code=404, detail="Conversation not found")
        else:
            if project_id is not None:
                project = db.get(Project, project_id)
                if project is None or project.user_id != current_user.id:
                    raise HTTPException(status_code=404, detail="Project not found")

            conversation = Conversation(
                user_id=current_user.id,
                project_id=project_id,
            )
            db.add(conversation)
            db.flush()
            is_new_conversation = True

        previous_messages = (
            db.query(Message)
            .options(joinedload(Message.attachments))
            .filter(Message.conversation_id == conversation.id)
            .order_by(Message.created_at.asc())
            .all()
        )

        has_raster_images = any(
            att.file_kind == "image"
            and att.image_data_url
            and not att.image_data_url.startswith("data:image/svg+xml")
            for att in processed_attachments
        ) or any(
            att.file_kind == "image"
            and att.image_data_url
            and not att.image_data_url.startswith("data:image/svg+xml")
            for msg in previous_messages
            for att in msg.attachments
        )

        user_settings = get_or_create_settings(db, current_user)

        chat_history: list = []

        personalization_parts: list[str] = []
        if user_settings.response_style and user_settings.response_style != "Balanced":
            personalization_parts.append(
                f"Preferred response style: {user_settings.response_style}."
            )
        if user_settings.about_user:
            personalization_parts.append(
                f"About the user:\n{user_settings.about_user}"
            )
        if user_settings.custom_instructions:
            personalization_parts.append(
                f"Custom instructions:\n{user_settings.custom_instructions}"
            )
        if personalization_parts:
            chat_history.append(
                SystemMessage(
                    content="User Personalization Preferences:\n"
                    + "\n\n".join(personalization_parts)
                )
            )

        if mode == "web_search":
            web_context = search_web_context(user_text, max_results=6)
            chat_history.append(
                SystemMessage(
                    content=(
                        "You are NEXUS AI with live web search enabled. Use the retrieved search "
                        "results below to provide an accurate, up-to-date response and include "
                        "relevant source links when helpful.\n\n" + web_context
                    )
                )
            )
        elif mode == "deep_research":
            research_context = search_web_context(user_text, max_results=10)
            chat_history.append(
                SystemMessage(
                    content=(
                        "You are NEXUS AI conducting Deep Research. Produce a thorough, well-structured "
                        "report with clear headings: Executive Summary, Key Findings, Detailed Analysis, "
                        "Trade-offs/Considerations, and Sources (citing URLs from the context when relevant).\n\n"
                        + research_context
                    )
                )
            )
        elif mode == "think":
            chat_history.append(
                SystemMessage(
                    content=(
                        "You are NEXUS AI in Thinking mode. Carefully reason through the problem, "
                        "consider edge cases, and provide a clear, detailed, well-structured answer."
                    )
                )
            )
        elif mode == "create_image":
            chat_history.append(
                SystemMessage(
                    content=(
                        "You are NEXUS AI in Visual Creation mode. Create a clean, high-craft standalone "
                        'SVG illustration, diagram, or visual chart inside <svg xmlns="http://www.w3.org/2000/svg" '
                        'viewBox="0 0 800 500">...</svg> that directly visualizes the user\'s request. '
                        "Use crisp shapes, rich colors, clear typography, and good spacing. Include a short "
                        "1-2 sentence caption outside the <svg> tag."
                    )
                )
            )

        for msg in previous_messages:
            if msg.role == "user":
                chat_history.append(
                    _build_human_message(
                        msg.content, msg.attachments, include_images=has_raster_images
                    )
                )
            elif msg.role == "assistant":
                chat_history.append(AIMessage(content=msg.content))

        user_message = Message(
            conversation_id=conversation.id,
            role="user",
            content=user_text,
        )
        db.add(user_message)
        db.flush()

        saved_attachments: list[MessageAttachment] = []
        for att in processed_attachments:
            db_att = MessageAttachment(
                message_id=user_message.id,
                filename=att.filename,
                content_type=att.content_type,
                file_kind=att.file_kind,
                file_size=att.file_size,
                extracted_text=att.extracted_text,
                image_data_url=att.image_data_url,
            )
            db.add(db_att)
            saved_attachments.append(db_att)
        if saved_attachments:
            db.flush()

        chat_history.append(
            _build_human_message(
                user_text, processed_attachments, include_images=has_raster_images
            )
        )

        if has_raster_images:
            active_model = vision_llm
        elif mode in {"think", "deep_research", "create_image"}:
            active_model = reasoning_llm
        elif (
            user_settings.default_model == "openai/gpt-oss-20b"
            and abs(user_settings.temperature - 0.3) < 1e-6
        ):
            active_model = llm
        elif (
            user_settings.default_model == "openai/gpt-oss-120b"
            and abs(user_settings.temperature - 0.3) < 1e-6
        ):
            active_model = reasoning_llm
        elif (
            user_settings.default_model == "qwen/qwen3.8-27b"
            and abs(user_settings.temperature - 0.3) < 1e-6
        ):
            active_model = vision_llm
        else:
            active_model = resolve_chat_llm(
                user_settings.default_model,
                user_settings.temperature,
            )

        result = active_model.invoke(chat_history)
        raw_reply = str(result.content)

        generated_svg_att: ProcessedAttachment | None = None
        final_reply = raw_reply
        if mode == "create_image":
            final_reply, generated_svg_att = _extract_svg_attachment(raw_reply)

        if is_new_conversation:
            title_source = user_text
            if processed_attachments:
                names = ", ".join(a.filename for a in processed_attachments)
                title_source = f"{user_text} (files: {names})"
            if not user_settings.auto_title or has_raster_images:
                # Skip extra sequential LLM round-trip on vision turns so new image chats
                # finish well within serverless execution limits
                conversation.title = _derive_fast_title(
                    user_text, final_reply, processed_attachments
                )
            else:
                try:
                    title_prompt = f"""
                    Generate a short and meaningful title
                    for this conversation.

                    User message: {title_source}

                    Rules:
                    - Maximum 6 words
                    - Keep it relevant to the message
                    - Return only the title
                    - Do not use quotation marks
                    """
                    title_result = llm.invoke(title_prompt)
                    generated_title = (
                        str(title_result.content).strip().strip('"').strip("'")
                    )
                    if not generated_title:
                        raise ValueError("Empty title generated")
                    conversation.title = generated_title
                except Exception:
                    conversation.title = _derive_fast_title(
                        user_text, final_reply, processed_attachments
                    )

        assistant_message = Message(
            conversation_id=conversation.id,
            role="assistant",
            content=final_reply,
        )
        db.add(assistant_message)
        db.flush()

        saved_assistant_attachments: list[MessageAttachment] = []
        if generated_svg_att is not None:
            svg_db_att = MessageAttachment(
                message_id=assistant_message.id,
                filename=generated_svg_att.filename,
                content_type=generated_svg_att.content_type,
                file_kind=generated_svg_att.file_kind,
                file_size=generated_svg_att.file_size,
                extracted_text=None,
                image_data_url=generated_svg_att.image_data_url,
            )
            db.add(svg_db_att)
            db.flush()
            saved_assistant_attachments.append(svg_db_att)

        db.commit()

        return ChatResponse(
            response=final_reply,
            conversation_id=conversation.id,
            attachments=[AttachmentItem.model_validate(a) for a in saved_attachments],
            assistant_attachments=[
                AttachmentItem.model_validate(a) for a in saved_assistant_attachments
            ],
        )

    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        logging.exception("Chat processing failed")
        err_msg = str(exc)
        if "413" in err_msg or "too large" in err_msg.lower():
            detail = "Uploaded image or message is too large for the AI model. Try a smaller file."
        elif "429" in err_msg or "rate" in err_msg.lower():
            detail = "AI rate limit reached briefly. Please try again in a few seconds."
        elif "timeout" in err_msg.lower() or "timed out" in err_msg.lower():
            detail = "AI response timed out. Please try again."
        else:
            detail = "Something went wrong while processing the chat"
        raise HTTPException(
            status_code=500,
            detail=detail,
        )


# Get uploaded files library
@router.get("/attachments", response_model=AttachmentLibraryResponse)
def get_attachment_library(
    q: str = Query(default=""),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(MessageAttachment, Message, Conversation)
        .join(Message, MessageAttachment.message_id == Message.id)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(Conversation.user_id == current_user.id)
        .order_by(MessageAttachment.created_at.desc())
        .all()
    )

    needle = q.strip().lower()
    items: list[LibraryAttachmentItem] = []
    for att, _, conv in rows:
        if needle and needle not in att.filename.lower() and needle not in conv.title.lower():
            continue
        items.append(
            LibraryAttachmentItem(
                id=att.id,
                filename=att.filename,
                content_type=att.content_type,
                file_kind=att.file_kind,
                file_size=att.file_size,
                image_data_url=att.image_data_url,
                conversation_id=conv.id,
                conversation_title=conv.title,
                created_at=att.created_at,
            )
        )

    return AttachmentLibraryResponse(attachments=items[:60])


# Get all conversations API endpoint
@router.get(
    "/conversations",
    response_model=ConversationListResponse,
)
def get_all_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversations = (
        db.query(Conversation)
        .filter(Conversation.user_id == current_user.id)
        .order_by(Conversation.is_pinned.desc(), Conversation.created_at.desc())
        .all()
    )
    conversation_list = [
        ConversationListItem.model_validate(conversation)
        for conversation in conversations
    ]
    return ConversationListResponse(conversations=conversation_list)


# Get conversation history API endpoint
@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=ChatHistoryResponse,
)
def get_conversation_history(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Conversation not found")

    messages = (
        db.query(Message)
        .options(joinedload(Message.attachments))
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
        .all()
    )

    history = [
        MessageHistoryItem(
            role=message.role,
            content=message.content,
            attachments=[
                AttachmentItem.model_validate(att) for att in message.attachments
            ],
        )
        for message in messages
    ]

    return ChatHistoryResponse(
        conversation_id=conversation_id,
        messages=history,
    )


# Chat API endpoint (JSON)
@router.post("/chat", response_model=ChatResponse)
def chat(
    request: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not request.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    reused = (
        _clone_library_attachments(db, request.attachment_ids, current_user.id)
        if request.attachment_ids
        else []
    )

    return _execute_chat_turn(
        db=db,
        current_user=current_user,
        user_text=request.message,
        conversation_id=request.conversation_id,
        project_id=request.project_id,
        processed_attachments=reused,
        mode=request.mode,
    )


# Chat API endpoint with file/image/PDF/document uploads
@router.post("/chat/upload", response_model=ChatResponse)
async def chat_with_uploads(
    message: str = Form(default=""),
    conversation_id: str | None = Form(default=None),
    project_id: str | None = Form(default=None),
    mode: str | None = Form(default=None),
    attachment_ids: str = Form(default=""),
    files: list[UploadFile] = File(default=[]),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    parsed_ids: list[str] = []
    if attachment_ids.strip():
        try:
            loaded = json.loads(attachment_ids)
            if isinstance(loaded, list):
                parsed_ids = [str(x) for x in loaded if x]
        except json.JSONDecodeError:
            parsed_ids = [x.strip() for x in attachment_ids.split(",") if x.strip()]

    cleaned_message = message.strip()
    if not cleaned_message and not files and not parsed_ids:
        raise HTTPException(
            status_code=400,
            detail="Please enter a message or attach at least one file.",
        )

    if len(files) + len(parsed_ids) > MAX_FILES_PER_MESSAGE:
        raise HTTPException(
            status_code=400,
            detail=f"You can attach up to {MAX_FILES_PER_MESSAGE} files per message.",
        )

    processed_attachments: list[ProcessedAttachment] = (
        _clone_library_attachments(db, parsed_ids, current_user.id)
        if parsed_ids
        else []
    )
    for upload in files:
        raw_bytes = await upload.read()
        try:
            processed = process_uploaded_file(
                filename=upload.filename or "attachment",
                content_type=upload.content_type,
                raw_bytes=raw_bytes,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        processed_attachments.append(processed)

    effective_message = cleaned_message or "Please analyze the attached file(s)."
    conv_id = conversation_id.strip() if conversation_id else None
    proj_id = project_id.strip() if project_id else None
    clean_mode = mode.strip() if mode else None

    return _execute_chat_turn(
        db=db,
        current_user=current_user,
        user_text=effective_message,
        conversation_id=conv_id or None,
        project_id=proj_id or None,
        processed_attachments=processed_attachments,
        mode=clean_mode or None,
    )


# Update conversation metadata (rename, pin, archive/close, move/remove project)
@router.patch(
    "/conversations/{conversation_id}",
    response_model=ConversationListItem,
)
def update_conversation(
    conversation_id: str,
    request: ConversationUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Conversation not found")

    fields_set = request.model_fields_set

    if "title" in fields_set:
        cleaned_title = (request.title or "").strip()
        if not cleaned_title:
            raise HTTPException(
                status_code=400,
                detail="Conversation title cannot be empty",
            )
        conversation.title = cleaned_title

    if "project_id" in fields_set:
        if request.project_id is not None:
            project = db.get(Project, request.project_id)
            if project is None or project.user_id != current_user.id:
                raise HTTPException(status_code=404, detail="Project not found")
        conversation.project_id = request.project_id

    if "is_pinned" in fields_set and request.is_pinned is not None:
        conversation.is_pinned = request.is_pinned

    if "is_closed" in fields_set and request.is_closed is not None:
        conversation.is_closed = request.is_closed

    db.commit()
    db.refresh(conversation)
    return ConversationListItem.model_validate(conversation)


# Delete conversation and its messages
@router.delete("/conversations/{conversation_id}")
def delete_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Conversation not found")

    db.delete(conversation)
    db.commit()
    return {"detail": "Conversation deleted", "id": conversation_id}
