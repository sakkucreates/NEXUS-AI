from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload

from app.database.dependencies import get_db
from app.database.models import Conversation, Message, Project, User, UserSettings
from app.schemas.settings import UserSettingsResponse, UserSettingsUpdate
from app.services.auth import get_current_user

router = APIRouter(prefix="/settings", tags=["Settings"])


def get_or_create_settings(db: Session, user: User) -> UserSettings:
    """Return the signed-in user's UserSettings row, creating defaults if missing."""
    settings = (
        db.query(UserSettings)
        .filter(UserSettings.user_id == user.id)
        .first()
    )
    if settings is None:
        settings = UserSettings(
            user_id=user.id,
            display_name=user.display_name,
            email=user.email,
            workspace_label=user.email,
        )
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


@router.get("/", response_model=UserSettingsResponse)
def get_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_or_create_settings(db, current_user)


@router.patch("/", response_model=UserSettingsResponse)
def update_settings(
    request: UserSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_or_create_settings(db, current_user)
    fields_set = request.model_fields_set

    if "display_name" in fields_set:
        cleaned = (request.display_name or "").strip()
        if not cleaned:
            raise HTTPException(
                status_code=400, detail="Display name cannot be empty"
            )
        settings.display_name = cleaned
        current_user.display_name = cleaned

    if "email" in fields_set:
        settings.email = (request.email or "").strip() or None

    if "workspace_label" in fields_set:
        cleaned_ws = (request.workspace_label or "").strip()
        if not cleaned_ws:
            raise HTTPException(
                status_code=400, detail="Workspace label cannot be empty"
            )
        settings.workspace_label = cleaned_ws

    if "avatar_color" in fields_set and request.avatar_color:
        settings.avatar_color = request.avatar_color.strip()

    if "plan" in fields_set and request.plan:
        settings.plan = request.plan.strip()

    if "theme" in fields_set and request.theme is not None:
        settings.theme = request.theme

    if "response_style" in fields_set and request.response_style is not None:
        settings.response_style = request.response_style

    if "about_user" in fields_set:
        settings.about_user = (request.about_user or "").strip() or None

    if "custom_instructions" in fields_set:
        settings.custom_instructions = (
            (request.custom_instructions or "").strip() or None
        )

    if "default_model" in fields_set and request.default_model is not None:
        settings.default_model = request.default_model

    if "temperature" in fields_set and request.temperature is not None:
        settings.temperature = round(float(request.temperature), 2)

    if "auto_title" in fields_set and request.auto_title is not None:
        settings.auto_title = request.auto_title

    settings.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(settings)
    return settings


@router.get("/export")
def export_workspace_data(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Export the signed-in user's projects, conversations, and messages as JSON."""
    projects = (
        db.query(Project)
        .filter(Project.user_id == current_user.id)
        .order_by(Project.created_at.desc())
        .all()
    )
    conversations = (
        db.query(Conversation)
        .options(joinedload(Conversation.messages).joinedload(Message.attachments))
        .filter(Conversation.user_id == current_user.id)
        .order_by(Conversation.created_at.desc())
        .all()
    )

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "account_email": current_user.email,
        "projects": [
            {
                "id": p.id,
                "name": p.name,
                "description": p.description,
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
            for p in projects
        ],
        "conversations": [
            {
                "id": c.id,
                "title": c.title,
                "project_id": c.project_id,
                "is_pinned": c.is_pinned,
                "is_closed": c.is_closed,
                "created_at": c.created_at.isoformat() if c.created_at else None,
                "messages": [
                    {
                        "id": m.id,
                        "role": m.role,
                        "content": m.content,
                        "created_at": m.created_at.isoformat() if m.created_at else None,
                        "attachments": [
                            {
                                "id": a.id,
                                "filename": a.filename,
                                "content_type": a.content_type,
                                "file_kind": a.file_kind,
                                "file_size": a.file_size,
                            }
                            for a in m.attachments
                        ],
                    }
                    for m in c.messages
                ],
            }
            for c in conversations
        ],
    }


@router.delete("/archived")
def clear_archived_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Delete all archived (is_closed=True) conversations for the current user."""
    archived = (
        db.query(Conversation)
        .filter(
            Conversation.user_id == current_user.id,
            Conversation.is_closed.is_(True),
        )
        .all()
    )
    count = len(archived)
    for conv in archived:
        db.delete(conv)
    db.commit()
    return {"deleted": count}
