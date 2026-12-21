
from pydantic import BaseModel, ConfigDict, Field
from datetime import datetime


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = None


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str | None
    created_at: datetime


class ProjectListResponse(BaseModel):
    projects: list[ProjectResponse]


class ProjectUpdate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str | None = None
