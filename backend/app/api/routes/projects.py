from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database.dependencies import get_db
from app.database.models import Conversation, Project, User
from app.schemas.project import (
    ProjectCreate,
    ProjectListResponse,
    ProjectResponse,
    ProjectUpdate,
)
from app.services.auth import get_current_user

router = APIRouter(prefix="/projects", tags=["Projects"])


# Create Project API
@router.post("/", response_model=ProjectResponse)
def create_project(
    request: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        project = Project(
            user_id=current_user.id,
            name=request.name.strip(),
            description=request.description,
        )

        if not project.name:
            raise HTTPException(
                status_code=400,
                detail="Project name cannot be empty",
            )

        db.add(project)
        db.commit()
        db.refresh(project)

        return project

    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Could not create project",
        )


# Get All Projects API
@router.get("/", response_model=ProjectListResponse)
def get_projects(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects = (
        db.query(Project)
        .filter(Project.user_id == current_user.id)
        .order_by(Project.created_at.desc())
        .all()
    )

    return ProjectListResponse(projects=projects)


# Update Project API
@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: str,
    request: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if project is None or project.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Project not found")

    cleaned_name = request.name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Project name cannot be empty")

    project.name = cleaned_name
    project.description = request.description
    db.commit()
    db.refresh(project)
    return project


# Delete Project API (keeps conversations as standalone chats)
@router.delete("/{project_id}")
def delete_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(Project, project_id)
    if project is None or project.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Project not found")

    db.query(Conversation).filter(
        Conversation.project_id == project_id,
        Conversation.user_id == current_user.id,
    ).update({Conversation.project_id: None})
    db.delete(project)
    db.commit()
    return {"detail": "Project deleted", "id": project_id}
