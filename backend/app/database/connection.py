import importlib.util
import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Use DATABASE_URL in production (e.g. PostgreSQL) or SQLite (/tmp on Vercel, backend/nexus.db locally)
BASE_DIR = Path(__file__).resolve().parents[2]
if os.getenv("VERCEL"):
    DEFAULT_SQLITE_URL = "sqlite:////tmp/nexus.db"
else:
    DEFAULT_SQLITE_URL = f"sqlite:///{(BASE_DIR / 'nexus.db').as_posix()}"

DATABASE_URL = os.getenv("DATABASE_URL") or DEFAULT_SQLITE_URL
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

if (
    DATABASE_URL.startswith("postgresql://")
    and importlib.util.find_spec("psycopg2") is None
    and importlib.util.find_spec("psycopg") is not None
):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

is_sqlite = DATABASE_URL.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {}
engine_kwargs = {"connect_args": connect_args}
if not is_sqlite:
    engine_kwargs.update(
        {
            "pool_pre_ping": True,
            "pool_recycle": 180,
            "pool_size": 5,
            "max_overflow": 5,
        }
    )

# Create database engine
engine = create_engine(
    DATABASE_URL,
    **engine_kwargs,
)

# Create database sessions
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

# Base class for database models
Base = declarative_base()
