from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class EmailCheckRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)


class EmailCheckResponse(BaseModel):
    email: str
    exists: bool
    display_name: str | None = None


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    display_name: str | None = Field(default=None, max_length=80)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    display_name: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
    claimed_legacy_chats: int = 0
    is_new_user: bool = False
