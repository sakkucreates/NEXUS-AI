import base64
import io
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from docx import Document as DocxDocument
from openpyxl import load_workbook
from PIL import Image, ImageOps, UnidentifiedImageError
from pypdf import PdfReader

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB per file
MAX_FILES_PER_MESSAGE = 5
MAX_EXTRACTED_CHARS = 24_000
MAX_IMAGE_DIMENSION = 1280
MAX_IMAGE_BYTES = 900 * 1024  # Keep base64 well below Groq/Vercel payload limits
MIN_IMAGE_DIMENSION = 32

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}
TEXT_EXTENSIONS = {
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".html",
    ".css",
    ".sql",
    ".log",
    ".yaml",
    ".yml",
    ".xml",
    ".ini",
}


@dataclass
class ProcessedAttachment:
    filename: str
    content_type: str
    file_kind: Literal["image", "document"]
    file_size: int
    extracted_text: str | None = None
    image_data_url: str | None = None


def _truncate_text(text: str) -> str:
    cleaned = text.strip()
    if len(cleaned) <= MAX_EXTRACTED_CHARS:
        return cleaned
    return (
        cleaned[:MAX_EXTRACTED_CHARS]
        + f"\n\n[...truncated {len(cleaned) - MAX_EXTRACTED_CHARS} characters...]"
    )


def _to_rgb(img: Image.Image) -> Image.Image:
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[3])
        return background
    return img.convert("RGB")


def _process_image(filename: str, raw_bytes: bytes) -> ProcessedAttachment:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            rgb = _to_rgb(img)

            width, height = rgb.size
            if width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
                rgb.thumbnail(
                    (MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION),
                    Image.Resampling.LANCZOS,
                )
                width, height = rgb.size

            # Groq vision models require >= 32px in both dimensions
            if width < MIN_IMAGE_DIMENSION or height < MIN_IMAGE_DIMENSION:
                target_w = max(width, MIN_IMAGE_DIMENSION)
                target_h = max(height, MIN_IMAGE_DIMENSION)
                padded = Image.new("RGB", (target_w, target_h), (255, 255, 255))
                padded.paste(rgb, (0, 0))
                rgb = padded

            # Encode as crisp, compact JPEG so large RGBA screenshots never trigger Groq 413
            encoded = b""
            for quality in (84, 72, 60):
                out = io.BytesIO()
                rgb.save(out, format="JPEG", quality=quality, optimize=True)
                encoded = out.getvalue()
                if len(encoded) <= MAX_IMAGE_BYTES:
                    break

            if len(encoded) > MAX_IMAGE_BYTES:
                rgb.thumbnail((960, 960), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                rgb.save(out, format="JPEG", quality=68, optimize=True)
                encoded = out.getvalue()

            mime = "image/jpeg"
            b64 = base64.b64encode(encoded).decode("ascii")
            return ProcessedAttachment(
                filename=filename,
                content_type=mime,
                file_kind="image",
                file_size=len(raw_bytes),
                image_data_url=f"data:{mime};base64,{b64}",
            )
    except UnidentifiedImageError as exc:
        raise ValueError(f"Invalid or corrupted image file: {filename}") from exc


def _extract_pdf(raw_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(raw_bytes))
    pages: list[str] = []
    for idx, page in enumerate(reader.pages, start=1):
        page_text = (page.extract_text() or "").strip()
        if page_text:
            pages.append(f"[Page {idx}]\n{page_text}")
    if not pages:
        return "[No extractable text found in this PDF. It may contain only scanned images.]"
    return _truncate_text("\n\n".join(pages))


def _extract_docx(raw_bytes: bytes) -> str:
    doc = DocxDocument(io.BytesIO(raw_bytes))
    parts: list[str] = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            cells = [cell.text.strip() for cell in row.cells]
            if any(cells):
                parts.append(" | ".join(cells))
    if not parts:
        return "[Document appears to be empty.]"
    return _truncate_text("\n".join(parts))


def _extract_xlsx(raw_bytes: bytes) -> str:
    wb = load_workbook(io.BytesIO(raw_bytes), data_only=True, read_only=True)
    try:
        sections: list[str] = []
        for sheet_name in wb.sheetnames[:10]:
            ws = wb[sheet_name]
            rows_text: list[str] = [f"[Sheet: {sheet_name}]"]
            for row_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                if row_idx > 200:
                    rows_text.append("[...additional rows omitted...]")
                    break
                if any(v is not None for v in row):
                    rows_text.append(" | ".join("" if v is None else str(v) for v in row))
            if len(rows_text) > 1:
                sections.append("\n".join(rows_text))
        if not sections:
            return "[Spreadsheet appears to be empty.]"
        return _truncate_text("\n\n".join(sections))
    finally:
        wb.close()


def _extract_text(raw_bytes: bytes) -> str:
    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")
    if not text.strip():
        return "[Text file appears to be empty.]"
    return _truncate_text(text)


def process_uploaded_file(
    filename: str,
    content_type: str | None,
    raw_bytes: bytes,
) -> ProcessedAttachment:
    """Validate and extract content or base64 data URL from an uploaded file."""
    safe_name = Path(filename or "attachment").name
    if not raw_bytes:
        raise ValueError(f"Uploaded file '{safe_name}' is empty.")
    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise ValueError(
            f"File '{safe_name}' exceeds the {MAX_FILE_SIZE_BYTES // (1024 * 1024)} MB limit."
        )

    ext = Path(safe_name).suffix.lower()
    mime = (content_type or "application/octet-stream").lower()

    if ext in IMAGE_EXTENSIONS or mime.startswith("image/"):
        return _process_image(safe_name, raw_bytes)

    if ext == ".pdf" or mime == "application/pdf":
        return ProcessedAttachment(
            filename=safe_name,
            content_type="application/pdf",
            file_kind="document",
            file_size=len(raw_bytes),
            extracted_text=_extract_pdf(raw_bytes),
        )

    if ext == ".docx" or mime == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        return ProcessedAttachment(
            filename=safe_name,
            content_type=mime,
            file_kind="document",
            file_size=len(raw_bytes),
            extracted_text=_extract_docx(raw_bytes),
        )

    if ext in {".xlsx", ".xlsm"} or mime == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        return ProcessedAttachment(
            filename=safe_name,
            content_type=mime,
            file_kind="document",
            file_size=len(raw_bytes),
            extracted_text=_extract_xlsx(raw_bytes),
        )

    if ext in TEXT_EXTENSIONS or mime.startswith("text/") or mime in {"application/json", "application/xml"}:
        return ProcessedAttachment(
            filename=safe_name,
            content_type=mime,
            file_kind="document",
            file_size=len(raw_bytes),
            extracted_text=_extract_text(raw_bytes),
        )

    raise ValueError(
        f"Unsupported file type '{ext or mime}' for '{safe_name}'. Supported: images, PDF, DOCX, XLSX, CSV, TXT, MD, JSON, and code files."
    )
