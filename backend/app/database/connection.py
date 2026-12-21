
import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Use DATABASE_URL in production (e.g. PostgreSQL) or local SQLite file in backend/
BASE_DIR = Path(__file__).resolve().parents[2]
DEFAULT_SQLITE_URL = f"sqlite:///{(BASE_DIR / 'nexus.db').as_posix()}"
DATABASE_URL = os.getenv("DATABASE_URL") or DEFAULT_SQLITE_URL

connect_args = (
    {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
)

# Create database engine
engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
)

# Create database sessions
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

# Base class for database models
Base = declarative_base()
