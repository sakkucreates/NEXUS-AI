from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


ThemeOption = Literal["midnight", "obsidian", "indigo"]
ResponseStyleOption = Literal[
    "Balanced", "Concise", "Detailed", "Friendly", "Technical"
]
ModelOption = Literal[
    "openai/gpt-oss-20b",
    "openai/gpt-oss-120b",
    "qwen/qwen3.8-27b",
]


class UserSettingsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    display_name: str
    email: str | None = None
    workspace_label: str
    avatar_color: str
    plan: str
    theme: str
    response_style: str
    about_user: str | None = None
    custom_instructions: str | None = None
    default_model: str
    temperature: float
    auto_title: bool
    updated_at: datetime


class UserSettingsUpdate(BaseModel):
    display_name: str | None = Field(default=None, max_length=80)
    email: str | None = Field(default=None, max_length=120)
    workspace_label: str | None = Field(default=None, max_length=80)
    avatar_color: str | None = Field(default=None, max_length=20)
    plan: str | None = Field(default=None, max_length=40)
    theme: ThemeOption | None = None
    response_style: ResponseStyleOption | None = None
    about_user: str | None = Field(default=None, max_length=2000)
    custom_instructions: str | None = Field(default=None, max_length=2000)
    default_model: ModelOption | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=1.0)
    auto_title: bool | None = None
