import re
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.database.dependencies import get_db
from app.database.models import Conversation, Project, User, UserSettings
from app.schemas.auth import (
    AuthResponse,
    EmailCheckRequest,
    EmailCheckResponse,
    LoginRequest,
    RegisterRequest,
    UserResponse,
)
from app.services.auth import (
    create_session_token,
    get_current_user,
    hash_password,
    revoke_session_token,
    security,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["Auth"])

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_email(email: str) -> str:
    cleaned = email.strip().lower()
    if not EMAIL_REGEX.match(cleaned):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address (e.g. name@gmail.com)",
        )
    return cleaned


@router.get("/status")
def auth_status(db: Session = Depends(get_db)):
    has_users = db.query(User).count() > 0
    unclaimed_conversations = (
        db.query(Conversation).filter(Conversation.user_id.is_(None)).count()
    )
    return {
        "has_users": has_users,
        "unclaimed_conversations": unclaimed_conversations,
    }


@router.post("/check-email", response_model=EmailCheckResponse)
def check_email(request: EmailCheckRequest, db: Session = Depends(get_db)):
    email = _normalize_email(request.email)
    user = db.query(User).filter(User.email == email).first()
    return EmailCheckResponse(
        email=email,
        exists=user is not None,
        display_name=user.display_name if user is not None else None,
    )


def _create_user_account(
    db: Session,
    email: str,
    password: str,
    display_name: str | None = None,
) -> tuple[User, int]:
    is_first_user = db.query(User).count() == 0
    default_name = email.split("@", 1)[0].replace(".", " ").title() or "NEXUS User"
    resolved_name = (display_name or "").strip() or default_name

    user = User(
        email=email,
        display_name=resolved_name,
        password_hash=hash_password(password),
    )
    db.add(user)
    db.flush()

    claimed_count = 0
    has_settings = False
    if is_first_user:
        claimed_count = (
            db.query(Conversation)
            .filter(Conversation.user_id.is_(None))
            .update({Conversation.user_id: user.id})
        )
        db.query(Project).filter(Project.user_id.is_(None)).update(
            {Project.user_id: user.id}
        )
        legacy_settings = db.get(UserSettings, "default")
        if legacy_settings is not None and legacy_settings.user_id is None:
            legacy_settings.user_id = user.id
            legacy_settings.display_name = resolved_name
            legacy_settings.email = email
            legacy_settings.workspace_label = email
            has_settings = True

    if not has_settings:
        db.add(
            UserSettings(
                user_id=user.id,
                display_name=resolved_name,
                email=email,
                workspace_label=email,
            )
        )

    db.commit()
    db.refresh(user)
    return user, claimed_count


@router.post("/continue", response_model=AuthResponse)
def continue_with_gmail(request: LoginRequest, db: Session = Depends(get_db)):
    """Sign in with an existing Gmail or automatically create a fresh account for a new Gmail."""
    email = _normalize_email(request.email)
    user = db.query(User).filter(User.email == email).first()

    if user is not None:
        if not verify_password(request.password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Incorrect password for this Gmail",
            )
        token = create_session_token(db, user.id)
        return AuthResponse(
            access_token=token,
            user=UserResponse.model_validate(user),
            is_new_user=False,
        )

    if len(request.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 6 characters",
        )

    user, claimed_count = _create_user_account(db, email=email, password=request.password)
    token = create_session_token(db, user.id)
    return AuthResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
        claimed_legacy_chats=claimed_count,
        is_new_user=True,
    )


@router.post("/register", response_model=AuthResponse)
def register(request: RegisterRequest, db: Session = Depends(get_db)):
    email = _normalize_email(request.email)
    existing = db.query(User).filter(User.email == email).first()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Please sign in.",
        )

    user, claimed_count = _create_user_account(
        db,
        email=email,
        password=request.password,
        display_name=request.display_name,
    )

    token = create_session_token(db, user.id)
    return AuthResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
        claimed_legacy_chats=claimed_count,
        is_new_user=True,
    )


@router.post("/login", response_model=AuthResponse)
def login(request: LoginRequest, db: Session = Depends(get_db)):
    email = _normalize_email(request.email)
    user = db.query(User).filter(User.email == email).first()
    if user is None or not verify_password(request.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_session_token(db, user.id)
    return AuthResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout")
def logout(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
):
    if credentials and credentials.scheme.lower() == "bearer":
        revoke_session_token(db, credentials.credentials)
    return {"detail": "Logged out"}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return UserResponse.model_validate(current_user)
