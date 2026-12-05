"""
core/knowledge/ingestion.py

Structure-aware document & image ingestion pipeline for NyxAI:
  - PDFs (.pdf): PyMuPDF page-by-page extraction with automatic Tesseract OCR fallback on scanned pages
  - Images (.png, .jpg, .jpeg, .webp, .bmp): Tesseract OCR + Pillow metadata extraction
  - Text / Markdown / Code / CSV / JSON: UTF-8 decoding with section tracking
"""

from __future__ import annotations

import asyncio
import mimetypes
import re
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from core.logging import get_logger

logger = get_logger(__name__)

_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".tif"}
_TEXT_EXTS = {
    ".txt", ".md", ".markdown", ".csv", ".json", ".yaml", ".yml",
    ".py", ".ts", ".tsx", ".js", ".jsx", ".html", ".css", ".sh", ".log", ".sql",
}


@dataclass
class ExtractedChunk:
    chunk_index: int
    page_number: int
    section_title: str
    content: str


@dataclass
class ExtractedDocument:
    filename: str
    file_type: str  # "pdf" | "image" | "text"
    content_type: str
    file_size: int
    page_count: int
    summary: str
    preview: str
    chunks: list[ExtractedChunk] = field(default_factory=list)


def _get_tessdata_args() -> list[str]:
    """Use project-local tessdata directory when present (works without system eng pack)."""
    candidates = [
        Path("./data/tessdata"),
        Path(__file__).resolve().parents[2] / "data" / "tessdata",
    ]
    for cand in candidates:
        if (cand / "eng.traineddata").is_file():
            return ["--tessdata-dir", str(cand), "-l", "eng"]
    return ["-l", "eng"]


def _run_tesseract_on_file(image_path: Path, psm: str = "6") -> str:
    """Run local Tesseract OCR binary on an image file."""
    cmd = ["tesseract", str(image_path), "stdout", *_get_tessdata_args(), "--psm", psm]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        out = (proc.stdout or "").strip()
        if proc.returncode != 0 and proc.stderr:
            logger.warning("tesseract_ocr_stderr", stderr=proc.stderr.strip()[:160])
        return out
    except Exception as exc:
        logger.warning("tesseract_ocr_failed", path=str(image_path), error=str(exc))
        return ""


def _ocr_image_bytes(raw_bytes: bytes, ext: str = ".png") -> str:
    """Preprocess image contrast/upscale when small and pick best Tesseract OCR pass."""
    from io import BytesIO
    from PIL import Image, ImageOps

    best = ""
    try:
        with Image.open(BytesIO(raw_bytes)) as im:
            gray = ImageOps.autocontrast(im.convert("L"))
            # Upscale smaller images so small ID/card fonts are legible to Tesseract
            if gray.width < 1400:
                scale = min(2.5, 1600 / max(gray.width, 1))
                gray = gray.resize(
                    (int(gray.width * scale), int(gray.height * scale)),
                    Image.Resampling.LANCZOS,
                )
            with tempfile.NamedTemporaryFile(suffix=".png", delete=True) as tmp:
                gray.save(tmp.name)
                for psm in ("6", "3"):
                    candidate = _run_tesseract_on_file(Path(tmp.name), psm=psm)
                    if len(candidate) > len(best):
                        best = candidate
                    if len(best) >= 60:
                        break
    except Exception:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=True) as tmp:
            Path(tmp.name).write_bytes(raw_bytes)
            best = _run_tesseract_on_file(Path(tmp.name), psm="6")
    return best


def _infer_section_title(block: str, fallback: str) -> str:
    """Detect Markdown or numbered section heading at start of a text block."""
    for line in block.splitlines()[:3]:
        clean = line.strip()
        if not clean:
            continue
        md_match = re.match(r"^#{1,4}\s+(.+)$", clean)
        if md_match:
            return md_match.group(1).strip()[:90]
        if len(clean) <= 72 and (
            clean.isupper() or re.match(r"^\d+(\.\d+)*[.)]\s+[A-Z]", clean)
        ):
            return clean[:90]
    return fallback


def chunk_pages(
    pages: list[tuple[int, str]],
    chunk_size: int = 750,
    overlap: int = 120,
) -> list[ExtractedChunk]:
    """Split extracted page texts into overlapping, structure-aware chunks."""
    chunks: list[ExtractedChunk] = []
    chunk_idx = 0
    current_section = "Overview"

    for page_num, page_text in pages:
        normalized = re.sub(r"\r\n?", "\n", page_text).strip()
        if not normalized:
            continue

        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", normalized) if p.strip()]
        buffer = ""

        def _flush(text_val: str, section: str) -> None:
            nonlocal chunk_idx
            cleaned = text_val.strip()
            if not cleaned:
                return
            chunks.append(
                ExtractedChunk(
                    chunk_index=chunk_idx,
                    page_number=page_num,
                    section_title=section,
                    content=cleaned,
                )
            )
            chunk_idx += 1

        for para in paragraphs:
            current_section = _infer_section_title(para, current_section)
            if len(para) > chunk_size:
                if buffer:
                    _flush(buffer, current_section)
                    buffer = ""
                # Slice oversized paragraph cleanly on sentence/word bounds
                start = 0
                while start < len(para):
                    end = min(len(para), start + chunk_size)
                    _flush(para[start:end], current_section)
                    if end >= len(para):
                        break
                    start = max(end - overlap, start + 1)
                continue

            if not buffer:
                buffer = para
            elif len(buffer) + 2 + len(para) <= chunk_size:
                buffer = f"{buffer}\n\n{para}"
            else:
                _flush(buffer, current_section)
                tail = buffer[-overlap:].strip() if overlap > 0 and len(buffer) > overlap else ""
                buffer = f"{tail}\n\n{para}".strip() if tail else para

        if buffer:
            _flush(buffer, current_section)

    return chunks


def _extract_pdf(raw_bytes: bytes) -> tuple[int, list[tuple[int, str]]]:
    """Extract page texts from PDF using PyMuPDF, falling back to high-DPI Tesseract OCR on scanned pages."""
    import pymupdf

    doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
    pages: list[tuple[int, str]] = []
    try:
        for idx in range(len(doc)):
            page = doc[idx]
            text = (page.get_text("text") or "").strip()
            if len(text) < 40:
                # Try rendered 250-DPI page first
                pix = page.get_pixmap(dpi=250)
                ocr_text = _ocr_image_bytes(pix.tobytes("png"), ext=".png")
                # Also try extracting embedded XObject images if rendered OCR was very short
                if len(ocr_text) < 40:
                    for info in page.get_images(full=True):
                        try:
                            base = doc.extract_image(info[0])
                            img_ocr = _ocr_image_bytes(base["image"], ext=f".{base.get('ext', 'png')}")
                            if len(img_ocr) > len(ocr_text):
                                ocr_text = img_ocr
                        except Exception:
                            continue
                if ocr_text:
                    text = ocr_text
            pages.append((idx + 1, text))
        return len(doc), pages
    finally:
        doc.close()


def _extract_image(filename: str, raw_bytes: bytes, saved_path: Path | None = None) -> list[tuple[int, str]]:
    """Extract metadata + preprocessed Tesseract OCR text from an uploaded image."""
    from io import BytesIO
    from PIL import Image

    dims = ""
    fmt = ""
    try:
        with Image.open(BytesIO(raw_bytes)) as im:
            dims = f"{im.width}x{im.height}"
            fmt = im.format or ""
    except Exception:
        pass

    ext = Path(filename).suffix or ".png"
    ocr_text = _ocr_image_bytes(raw_bytes, ext=ext)

    header = f"Uploaded Image: {filename}" + (f" ({fmt} {dims})" if dims else "")
    body = ocr_text if ocr_text else "No readable text detected by OCR; visual image attachment stored."
    return [(1, f"{header}\n\n{body}")]


def _extract_sync(
    filename: str,
    raw_bytes: bytes,
    content_type: str | None = None,
    saved_path: Path | None = None,
) -> ExtractedDocument:
    ext = Path(filename).suffix.lower()
    mime = content_type or mimetypes.guess_type(filename)[0] or "application/octet-stream"

    if ext == ".pdf" or mime == "application/pdf":
        file_type = "pdf"
        page_count, pages = _extract_pdf(raw_bytes)
    elif ext in _IMAGE_EXTS or mime.startswith("image/"):
        file_type = "image"
        page_count = 1
        pages = _extract_image(filename, raw_bytes, saved_path=saved_path)
    elif ext in _TEXT_EXTS or mime.startswith("text/") or "json" in mime:
        file_type = "text"
        text = raw_bytes.decode("utf-8", errors="replace")
        page_count = 1
        pages = [(1, text)]
    else:
        # Best-effort UTF-8 fallback
        file_type = "text"
        text = raw_bytes.decode("utf-8", errors="replace")
        page_count = 1
        pages = [(1, text)]

    chunks = chunk_pages(pages)
    if not chunks:
        chunks = [
            ExtractedChunk(
                chunk_index=0,
                page_number=1,
                section_title="Metadata",
                content=f"Uploaded file '{filename}' ({file_type}, {len(raw_bytes)} bytes) with empty extractable text.",
            )
        ]

    combined = "\n".join(c.content for c in chunks[:3])
    preview = re.sub(r"\s+", " ", combined).strip()[:280]
    summary = f"{file_type.upper()} document with {page_count} page(s) and {len(chunks)} searchable chunk(s)."

    return ExtractedDocument(
        filename=filename,
        file_type=file_type,
        content_type=mime,
        file_size=len(raw_bytes),
        page_count=page_count,
        summary=summary,
        preview=preview,
        chunks=chunks,
    )


async def ingest_bytes_to_chunks(
    filename: str,
    raw_bytes: bytes,
    content_type: str | None = None,
    saved_path: Path | None = None,
) -> ExtractedDocument:
    """Async wrapper running CPU-bound PDF/OCR extraction in worker thread."""
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        None,
        lambda: _extract_sync(
            filename=filename,
            raw_bytes=raw_bytes,
            content_type=content_type,
            saved_path=saved_path,
        ),
    )

