import io
import struct
import sys
import zlib
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from openpyxl import Workbook
from pypdf import PdfWriter
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database.connection import Base  # noqa: E402
from app.database.dependencies import get_db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def raw_client(tmp_path):
    """Provide an unauthenticated FastAPI TestClient backed by a temp SQLite DB."""
    db_file = tmp_path / "test_nexus.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


@pytest.fixture()
def client(raw_client: TestClient):
    """Provide an authenticated TestClient registered as a default Gmail account."""
    res = raw_client.post(
        "/auth/register",
        json={
            "email": "nexus@gmail.com",
            "password": "password123",
            "display_name": "NEXUS User",
        },
    )
    assert res.status_code == 200
    token = res.json()["access_token"]
    raw_client.headers.update({"Authorization": f"Bearer {token}"})
    return raw_client


def test_root_and_health(client: TestClient):
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert root_res.json()["status"] == "Backend is running"

    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "healthy"


def test_create_and_list_projects(client: TestClient):
    empty_res = client.get("/projects/")
    assert empty_res.status_code == 200
    assert empty_res.json() == {"projects": []}

    create_res = client.post(
        "/projects/",
        json={"name": "  Nexus Core  ", "description": "Workspace project"},
    )
    assert create_res.status_code == 200
    created = create_res.json()
    assert created["name"] == "Nexus Core"
    assert created["description"] == "Workspace project"
    assert "id" in created

    list_res = client.get("/projects/")
    assert list_res.status_code == 200
    projects = list_res.json()["projects"]
    assert len(projects) == 1
    assert projects[0]["id"] == created["id"]
    assert projects[0]["name"] == "Nexus Core"


def test_create_project_rejects_blank_name(client: TestClient):
    res = client.post("/projects/", json={"name": "   ", "description": None})
    assert res.status_code == 400
    assert res.json()["detail"] == "Project name cannot be empty"


def test_chat_lifecycle_and_history(client: TestClient):
    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="First assistant reply"),
            MagicMock(content='"Project Planning Chat"'),
            MagicMock(content="Second assistant reply"),
        ]

        res1 = client.post("/chat", json={"message": "Help me plan Nexus AI"})
        assert res1.status_code == 200
        body1 = res1.json()
        assert body1["response"] == "First assistant reply"
        conv_id = body1["conversation_id"]

        res2 = client.post(
            "/chat",
            json={"message": "What is next?", "conversation_id": conv_id},
        )
        assert res2.status_code == 200
        assert res2.json() == {
            "response": "Second assistant reply",
            "conversation_id": conv_id,
            "attachments": [],
            "assistant_attachments": [],
        }

    convs_res = client.get("/conversations")
    assert convs_res.status_code == 200
    convs = convs_res.json()["conversations"]
    assert len(convs) == 1
    assert convs[0]["id"] == conv_id
    assert convs[0]["title"] == "Project Planning Chat"

    hist_res = client.get(f"/conversations/{conv_id}/messages")
    assert hist_res.status_code == 200
    assert hist_res.json() == {
        "conversation_id": conv_id,
        "messages": [
            {"role": "user", "content": "Help me plan Nexus AI", "attachments": []},
            {"role": "assistant", "content": "First assistant reply", "attachments": []},
            {"role": "user", "content": "What is next?", "attachments": []},
            {"role": "assistant", "content": "Second assistant reply", "attachments": []},
        ],
    }


def test_chat_and_history_error_cases(client: TestClient):
    assert client.post("/chat", json={"message": ""}).status_code == 422
    assert client.post("/chat", json={"message": "   "}).status_code == 400
    assert (
        client.post(
            "/chat", json={"message": "hi", "conversation_id": "missing"}
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/chat", json={"message": "hi", "project_id": "missing-project"}
        ).status_code
        == 404
    )
    assert client.get("/conversations/missing/messages").status_code == 404


def test_conversation_management_pin_rename_archive_move_delete(client: TestClient):
    project_res = client.post("/projects/", json={"name": "RAG Pipeline"})
    assert project_res.status_code == 200
    project_id = project_res.json()["id"]

    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="Reply 1"),
            MagicMock(content="First Chat"),
            MagicMock(content="Reply 2"),
            MagicMock(content="Second Chat"),
        ]
        c1 = client.post("/chat", json={"message": "One"}).json()["conversation_id"]
        c2 = client.post(
            "/chat", json={"message": "Two", "project_id": project_id}
        ).json()["conversation_id"]

    # Initially c2 is newer, and c2 starts inside the project
    convs = client.get("/conversations").json()["conversations"]
    assert [c["id"] for c in convs] == [c2, c1]
    assert convs[0]["project_id"] == project_id

    # Pin c1 -> c1 should sort before c2
    pin_res = client.patch(f"/conversations/{c1}", json={"is_pinned": True})
    assert pin_res.status_code == 200
    assert pin_res.json()["is_pinned"] is True

    convs = client.get("/conversations").json()["conversations"]
    assert [c["id"] for c in convs] == [c1, c2]

    # Rename c1
    rename_res = client.patch(f"/conversations/{c1}", json={"title": "  Renamed Chat  "})
    assert rename_res.status_code == 200
    assert rename_res.json()["title"] == "Renamed Chat"
    assert rename_res.json()["is_pinned"] is True

    # Move c1 to project, then remove c2 from project
    move_res = client.patch(f"/conversations/{c1}", json={"project_id": project_id})
    assert move_res.status_code == 200
    assert move_res.json()["project_id"] == project_id

    remove_res = client.patch(f"/conversations/{c2}", json={"project_id": None})
    assert remove_res.status_code == 200
    assert remove_res.json()["project_id"] is None

    # Archive / close c1, then unarchive
    arch_res = client.patch(f"/conversations/{c1}", json={"is_closed": True})
    assert arch_res.status_code == 200
    assert arch_res.json()["is_closed"] is True

    # Validation & missing ID checks
    assert (
        client.patch(f"/conversations/{c1}", json={"title": "   "}).status_code == 400
    )
    assert (
        client.patch(f"/conversations/{c1}", json={"project_id": "bad-id"}).status_code
        == 404
    )
    assert (
        client.patch("/conversations/bad-id", json={"is_pinned": True}).status_code
        == 404
    )

    # Delete c2
    del_res = client.delete(f"/conversations/{c2}")
    assert del_res.status_code == 200
    assert client.get(f"/conversations/{c2}/messages").status_code == 404


def test_project_update_and_delete_unlinks_conversations(client: TestClient):
    p_res = client.post("/projects/", json={"name": "ADK Project", "description": "v1"})
    project_id = p_res.json()["id"]

    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="Reply"),
            MagicMock(content="Linked Chat"),
        ]
        conv_id = client.post(
            "/chat", json={"message": "Hello", "project_id": project_id}
        ).json()["conversation_id"]

    upd = client.patch(
        f"/projects/{project_id}",
        json={"name": "ADK v2", "description": "updated"},
    )
    assert upd.status_code == 200
    assert upd.json()["name"] == "ADK v2"
    assert upd.json()["description"] == "updated"

    del_p = client.delete(f"/projects/{project_id}")
    assert del_p.status_code == 200
    assert client.get("/projects/").json()["projects"] == []

    # Conversation should still exist, just unlinked from the deleted project
    convs = client.get("/conversations").json()["conversations"]
    assert len(convs) == 1
    assert convs[0]["id"] == conv_id
    assert convs[0]["project_id"] is None


def _make_png_bytes(width: int = 40, height: int = 40) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = b"".join(b"\x00" + b"\x20\x80\xff" * width for _ in range(height))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack("!IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


def _make_blank_pdf_bytes() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_docx_bytes(text: str) -> bytes:
    doc = DocxDocument()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_xlsx_bytes(rows: list[list[str]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_chat_upload_image_uses_vision_llm_and_persists(client: TestClient):
    png_bytes = _make_png_bytes()

    with (
        patch("app.api.routes.chat.vision_llm") as mock_vision,
        patch("app.api.routes.chat.llm") as mock_llm,
    ):
        mock_vision.invoke.return_value = MagicMock(content="Blue screenshot analyzed")
        mock_llm.invoke.return_value = MagicMock(content="Screenshot Analysis")

        res = client.post(
            "/chat/upload",
            data={"message": "What is in this screenshot?"},
            files=[("files", ("screen.png", png_bytes, "image/png"))],
        )

    assert res.status_code == 200
    body = res.json()
    assert body["response"] == "Blue screenshot analyzed"
    assert mock_llm.invoke.call_count == 0
    assert len(body["attachments"]) == 1
    assert body["attachments"][0]["file_kind"] == "image"
    assert body["attachments"][0]["image_data_url"].startswith("data:image/jpeg;base64,")

    # Ensure vision_llm received multimodal image_url block
    sent_messages = mock_vision.invoke.call_args[0][0]
    assert isinstance(sent_messages[-1].content, list)
    assert any(b.get("type") == "image_url" for b in sent_messages[-1].content)

    # Verify history preserves attachment thumbnail
    hist = client.get(f"/conversations/{body['conversation_id']}/messages")
    assert hist.status_code == 200
    assert len(hist.json()["messages"][0]["attachments"]) == 1


def test_chat_upload_documents_extracts_text_and_remembers_context(client: TestClient):
    docx_bytes = _make_docx_bytes("Project Nexus Q4 revenue target is $500k.")
    xlsx_bytes = _make_xlsx_bytes([["Item", "Cost"], ["GPU", "1200"]])
    pdf_bytes = _make_blank_pdf_bytes()

    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="Analyzed all 3 documents."),
            MagicMock(content="Document Summary"),
            MagicMock(content="The target is $500k."),
        ]

        res = client.post(
            "/chat/upload",
            data={"message": ""},
            files=[
                ("files", ("plan.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
                ("files", ("budget.xlsx", xlsx_bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")),
                ("files", ("scan.pdf", pdf_bytes, "application/pdf")),
            ],
        )
        assert res.status_code == 200
        body = res.json()
        conv_id = body["conversation_id"]
        assert len(body["attachments"]) == 3

        first_call_msgs = mock_llm.invoke.call_args_list[0][0][0]
        assert "Project Nexus Q4 revenue target is $500k." in first_call_msgs[-1].content
        assert "GPU | 1200" in first_call_msgs[-1].content
        assert "No extractable text found in this PDF" in first_call_msgs[-1].content

        # Follow-up text question should still include extracted document context
        follow_res = client.post(
            "/chat",
            json={"message": "What was the revenue target?", "conversation_id": conv_id},
        )
        assert follow_res.status_code == 200
        followup_msgs = mock_llm.invoke.call_args_list[2][0][0]
        assert "Project Nexus Q4 revenue target is $500k." in followup_msgs[0].content


def test_chat_upload_validation_errors(client: TestClient):
    res_empty = client.post("/chat/upload", data={"message": "   "})
    assert res_empty.status_code == 400

    res_bad = client.post(
        "/chat/upload",
        data={"message": "check"},
        files=[("files", ("malware.exe", b"MZ123", "application/octet-stream"))],
    )
    assert res_bad.status_code == 400
    assert "Unsupported file type" in res_bad.json()["detail"]


def test_attachment_library_and_reuse(client: TestClient):
    docx_bytes = _make_docx_bytes("Library reusable memo content.")
    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="Read memo."),
            MagicMock(content="Memo Chat"),
            MagicMock(content="Reused memo successfully."),
            MagicMock(content="Reuse Chat"),
        ]
        up = client.post(
            "/chat/upload",
            data={"message": "Summarize"},
            files=[("files", ("memo.docx", docx_bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))],
        )
        assert up.status_code == 200

        lib = client.get("/attachments", params={"q": "memo"})
        assert lib.status_code == 200
        items = lib.json()["attachments"]
        assert len(items) == 1
        att_id = items[0]["id"]
        assert items[0]["filename"] == "memo.docx"

        reuse = client.post(
            "/chat",
            json={"message": "Analyze again", "attachment_ids": [att_id]},
        )
        assert reuse.status_code == 200
        assert len(reuse.json()["attachments"]) == 1
        call_msgs = mock_llm.invoke.call_args_list[2][0][0]
        assert "Library reusable memo content." in call_msgs[-1].content


def test_chat_modes_think_web_search_deep_research_and_create_image(client: TestClient):
    with (
        patch("app.api.routes.chat.reasoning_llm") as mock_reason,
        patch("app.api.routes.chat.llm") as mock_llm,
        patch("app.api.routes.chat.search_web_context", return_value="Live Web Search Results:\n1. [News] Sample"),
    ):
        mock_llm.invoke.return_value = MagicMock(content="Mode Chat")
        mock_reason.invoke.side_effect = [
            MagicMock(content="Detailed step-by-step answer."),
            MagicMock(content="Comprehensive deep research report."),
            MagicMock(
                content='A bright architecture diagram.\n<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#7c3aed"/></svg>'
            ),
        ]

        r_think = client.post("/chat", json={"message": "Explain CAP theorem", "mode": "think"})
        assert r_think.status_code == 200
        assert r_think.json()["response"] == "Detailed step-by-step answer."

        r_deep = client.post("/chat", json={"message": "AI agents 2026", "mode": "deep_research"})
        assert r_deep.status_code == 200
        assert "deep research report" in r_deep.json()["response"].lower()

        r_img = client.post("/chat", json={"message": "Draw a purple circle", "mode": "create_image"})
        assert r_img.status_code == 200
        img_body = r_img.json()
        assert len(img_body["assistant_attachments"]) == 1
        assert img_body["assistant_attachments"][0]["content_type"] == "image/svg+xml"
        assert img_body["assistant_attachments"][0]["image_data_url"].startswith("data:image/svg+xml;base64,")

    with (
        patch("app.api.routes.chat.llm") as mock_llm,
        patch("app.api.routes.chat.search_web_context", return_value="Live Web Search Results:\n1. [Wikipedia] FastAPI"),
    ):
        mock_llm.invoke.side_effect = [
            MagicMock(content="FastAPI latest info with sources."),
            MagicMock(content="FastAPI Search"),
        ]
        r_web = client.post("/chat", json={"message": "What is FastAPI?", "mode": "web_search"})
        assert r_web.status_code == 200
        assert "FastAPI latest info" in r_web.json()["response"]


def test_user_settings_personalization_export_and_clear_archived(client: TestClient):
    get_res = client.get("/settings/")
    assert get_res.status_code == 200
    defaults = get_res.json()
    assert defaults["display_name"] == "NEXUS User"
    assert defaults["default_model"] == "openai/gpt-oss-20b"
    assert defaults["auto_title"] is True

    patch_res = client.patch(
        "/settings/",
        json={
            "display_name": "Sakshi Sharma",
            "email": "sakshi@example.com",
            "workspace_label": "Free",
            "avatar_color": "#2563eb",
            "theme": "obsidian",
            "response_style": "Concise",
            "about_user": "Full-stack AI engineer",
            "custom_instructions": "Use bullet points.",
            "auto_title": False,
        },
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["display_name"] == "Sakshi Sharma"
    assert updated["theme"] == "obsidian"
    assert updated["auto_title"] is False

    # Validation checks
    assert client.patch("/settings/", json={"display_name": "   "}).status_code == 400
    assert client.patch("/settings/", json={"temperature": 1.8}).status_code == 422

    # Chat should inject personalization and skip title LLM when auto_title=False
    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.return_value = MagicMock(content="Concise bullet reply.")
        chat_res = client.post("/chat", json={"message": "Summarize FastAPI benefits in five words"})
        assert chat_res.status_code == 200
        assert mock_llm.invoke.call_count == 1
        sent_msgs = mock_llm.invoke.call_args[0][0]
        assert "Full-stack AI engineer" in sent_msgs[0].content
        assert "Use bullet points." in sent_msgs[0].content
        assert "Preferred response style: Concise." in sent_msgs[0].content
        conv_id = chat_res.json()["conversation_id"]

    # Archive conversation, export data, then clear archived
    client.patch(f"/conversations/{conv_id}", json={"is_closed": True})
    exp = client.get("/settings/export")
    assert exp.status_code == 200
    assert len(exp.json()["conversations"]) == 1

    clr = client.delete("/settings/archived")
    assert clr.status_code == 200
    assert clr.json()["deleted"] == 1
    assert client.get("/conversations").json()["conversations"] == []


def test_multi_user_auth_logout_and_strict_isolation(raw_client: TestClient):
    # Unauthenticated calls must be rejected
    assert raw_client.get("/conversations").status_code == 401
    assert raw_client.get("/projects/").status_code == 401
    assert raw_client.get("/settings/").status_code == 401

    # Check email before registration -> exists=False
    chk_new = raw_client.post("/auth/check-email", json={"email": "alice@gmail.com"})
    assert chk_new.status_code == 200
    assert chk_new.json() == {"email": "alice@gmail.com", "exists": False, "display_name": None}

    # Register Account A
    reg_a = raw_client.post(
        "/auth/register",
        json={
            "email": "alice@gmail.com",
            "password": "secret123",
            "display_name": "Alice",
        },
    )
    assert reg_a.status_code == 200
    token_a = reg_a.json()["access_token"]
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # Check email after registration -> exists=True
    chk_existing = raw_client.post("/auth/check-email", json={"email": "ALICE@gmail.com"})
    assert chk_existing.status_code == 200
    assert chk_existing.json() == {"email": "alice@gmail.com", "exists": True, "display_name": "Alice"}

    # Account A creates a project and a conversation
    proj_a = raw_client.post(
        "/projects/", json={"name": "Alice Secret Project"}, headers=headers_a
    )
    assert proj_a.status_code == 200
    proj_a_id = proj_a.json()["id"]

    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [
            MagicMock(content="Alice reply"),
            MagicMock(content="Alice Chat"),
        ]
        chat_a = raw_client.post(
            "/chat",
            json={"message": "Hello from Alice", "project_id": proj_a_id},
            headers=headers_a,
        )
        assert chat_a.status_code == 200
        conv_a_id = chat_a.json()["conversation_id"]

    # Register Account B (different Gmail)
    reg_b = raw_client.post(
        "/auth/register",
        json={
            "email": "bob@gmail.com",
            "password": "secret456",
            "display_name": "Bob",
        },
    )
    assert reg_b.status_code == 200
    token_b = reg_b.json()["access_token"]
    headers_b = {"Authorization": f"Bearer {token_b}"}

    # Bob must have an isolated empty workspace and cannot access Alice's data
    assert raw_client.get("/conversations", headers=headers_b).json()["conversations"] == []
    assert raw_client.get("/projects/", headers=headers_b).json()["projects"] == []
    assert raw_client.get("/settings/", headers=headers_b).json()["email"] == "bob@gmail.com"
    assert (
        raw_client.get(
            f"/conversations/{conv_a_id}/messages", headers=headers_b
        ).status_code
        == 404
    )
    assert (
        raw_client.patch(
            f"/conversations/{conv_a_id}",
            json={"title": "Hacked"},
            headers=headers_b,
        ).status_code
        == 404
    )
    assert (
        raw_client.delete(f"/projects/{proj_a_id}", headers=headers_b).status_code
        == 404
    )

    # Logout revokes token_b
    assert raw_client.post("/auth/logout", headers=headers_b).status_code == 200
    assert raw_client.get("/auth/me", headers=headers_b).status_code == 401

    # Login back into Alice's Gmail restores her data
    login_a = raw_client.post(
        "/auth/login", json={"email": "alice@gmail.com", "password": "secret123"}
    )
    assert login_a.status_code == 200
    new_headers_a = {"Authorization": f"Bearer {login_a.json()['access_token']}"}
    assert len(raw_client.get("/conversations", headers=new_headers_a).json()["conversations"]) == 1
    assert len(raw_client.get("/projects/", headers=new_headers_a).json()["projects"]) == 1


def test_first_user_claims_preexisting_default_settings_without_integrity_error(tmp_path):
    from app.database.connection import Base
    from app.database.dependencies import get_db
    from app.database.models import Conversation, Project, UserSettings

    db_file = tmp_path / "legacy_nexus.db"
    engine = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    # Seed pre-auth legacy rows just like nexus.db before multi-user migration
    db = TestingSessionLocal()
    db.add(UserSettings(id="default", display_name="NEXUS User", user_id=None))
    db.add(Project(name="Legacy Project", user_id=None))
    db.add(Conversation(title="Legacy Chat", user_id=None))
    db.commit()
    db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as tc:
            reg = tc.post(
                "/auth/register",
                json={
                    "email": "sakshi@gmail.com",
                    "password": "password123",
                    "display_name": "Sakshi Sharma",
                },
            )
            assert reg.status_code == 200
            body = reg.json()
            assert body["claimed_legacy_chats"] == 1
            headers = {"Authorization": f"Bearer {body['access_token']}"}
            assert len(tc.get("/conversations", headers=headers).json()["conversations"]) == 1
            assert len(tc.get("/projects/", headers=headers).json()["projects"]) == 1
            settings = tc.get("/settings/", headers=headers).json()
            assert settings["email"] == "sakshi@gmail.com"
            assert settings["display_name"] == "Sakshi Sharma"
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


def test_unified_continue_with_gmail_new_and_existing(raw_client: TestClient):
    # Short password rejected for brand new Gmail
    short = raw_client.post(
        "/auth/continue", json={"email": "new@gmail.com", "password": "123"}
    )
    assert short.status_code == 400

    # New Gmail creates account & starts fresh
    first = raw_client.post(
        "/auth/continue", json={"email": "firstuser@gmail.com", "password": "mypassword1"}
    )
    assert first.status_code == 200
    assert first.json()["is_new_user"] is True
    h1 = {"Authorization": f"Bearer {first.json()['access_token']}"}
    with patch("app.api.routes.chat.llm") as mock_llm:
        mock_llm.invoke.side_effect = [MagicMock(content="Hi"), MagicMock(content="First Chat")]
        raw_client.post("/chat", json={"message": "Hello"}, headers=h1)
    assert len(raw_client.get("/conversations", headers=h1).json()["conversations"]) == 1

    # Different new Gmail gets brand-new empty interface
    second = raw_client.post(
        "/auth/continue", json={"email": "seconduser@gmail.com", "password": "mypassword2"}
    )
    assert second.status_code == 200
    assert second.json()["is_new_user"] is True
    h2 = {"Authorization": f"Bearer {second.json()['access_token']}"}
    assert raw_client.get("/conversations", headers=h2).json()["conversations"] == []

    # Wrong password on existing Gmail returns 401
    wrong = raw_client.post(
        "/auth/continue", json={"email": "firstuser@gmail.com", "password": "wrong"}
    )
    assert wrong.status_code == 401

    # Existing Gmail + correct password restores existing interface & chats
    back = raw_client.post(
        "/auth/continue", json={"email": "firstuser@gmail.com", "password": "mypassword1"}
    )
    assert back.status_code == 200
    assert back.json()["is_new_user"] is False
    h1_again = {"Authorization": f"Bearer {back.json()['access_token']}"}
    assert len(raw_client.get("/conversations", headers=h1_again).json()["conversations"]) == 1


def test_large_rgba_screenshot_is_compressed_to_compact_jpeg():
    import os
    from PIL import Image
    from app.services.attachments import MAX_IMAGE_BYTES, process_uploaded_file

    img = Image.frombytes("RGBA", (1500, 1500), os.urandom(1500 * 1500 * 4))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    raw_png = buf.getvalue()
    assert len(raw_png) > MAX_IMAGE_BYTES

    processed = process_uploaded_file("linkedin-post.png", "image/png", raw_png)
    assert processed.content_type == "image/jpeg"
    assert processed.image_data_url is not None
    # Base64 length is ~4/3 of binary bytes; verify decoded bytes fit MAX_IMAGE_BYTES
    b64_part = processed.image_data_url.split(",", 1)[1]
    assert len(b64_part) * 3 // 4 <= MAX_IMAGE_BYTES


def test_unhandled_error_preserves_cors_headers():
    def broken_db():
        raise RuntimeError("Simulated database outage")

    app.dependency_overrides[get_db] = broken_db
    try:
        with TestClient(app, raise_server_exceptions=False) as err_client:
            res = err_client.get(
                "/conversations",
                headers={
                    "Authorization": "Bearer any-token",
                    "Origin": "https://nexus-ai-sakku3.vercel.app",
                },
            )
        assert res.status_code == 500
        assert res.headers.get("access-control-allow-origin") == "https://nexus-ai-sakku3.vercel.app"
        assert res.json()["detail"] == "Unexpected server error. Please try again."
    finally:
        app.dependency_overrides.clear()
