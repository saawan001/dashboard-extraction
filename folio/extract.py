import csv
import io
import os
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

SUPPORTED = {"pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "txt", "jpg", "jpeg", "png"}
LEGACY = {"doc": "docx", "xls": "xlsx", "ppt": "pptx"}
OFFICE = set(LEGACY.values())
MAX_SECTIONS = 600
MAX_TEXT = 400_000


class ExtractionError(ValueError):
    pass


def validate_format(data, ext):
    expected = {
        "pdf": b"%PDF-", "doc": b"\xd0\xcf\x11\xe0", "xls": b"\xd0\xcf\x11\xe0",
        "ppt": b"\xd0\xcf\x11\xe0", "png": b"\x89PNG\r\n\x1a\n",
        "jpg": b"\xff\xd8\xff", "jpeg": b"\xff\xd8\xff",
    }
    if ext in expected and not data.startswith(expected[ext]):
        raise ExtractionError("The file signature does not match its extension.")
    if ext in OFFICE:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                entries = archive.infolist()
                main = {"docx": "word/document.xml", "xlsx": "xl/workbook.xml",
                        "pptx": "ppt/presentation.xml"}[ext]
                if len(entries) > 4000 or sum(e.file_size for e in entries) > 120_000_000:
                    raise ExtractionError("The expanded Office document exceeds processing limits.")
                if main not in archive.namelist():
                    raise ExtractionError("The file contents do not match the selected Office format.")
        except zipfile.BadZipFile as exc:
            raise ExtractionError("This Office document is damaged or encrypted.") from exc
    if ext in {"csv", "txt"}:
        decode_text(data)


def decode_text(data):
    try:
        text = data.decode("utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ExtractionError("Save text or CSV files as UTF-8 or UTF-16 and upload again.") from exc
    if "\0" in text:
        raise ExtractionError("This file contains binary data.")
    return text


def convert(data, ext):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        source = root / f"document.{ext}"
        source.write_bytes(data)
        target = LEGACY[ext]
        try:
            subprocess.run(
                [os.getenv("SOFFICE", "soffice"), f"-env:UserInstallation={(root / 'profile').as_uri()}",
                 "--headless", "--convert-to", target, "--outdir", directory, str(source)],
                capture_output=True, timeout=60, check=True,
            )
            return (root / f"document.{target}").read_bytes(), target
        except (OSError, subprocess.SubprocessError) as exc:
            raise ExtractionError("Legacy Office conversion failed. Check LibreOffice or upload a modern Office file.") from exc


def _clean_pdf_table(raw_rows):
    cleaned = []
    for row in raw_rows:
        cells = [re.sub(r"\s+", " ", str(c or "")).strip() for c in row]
        if any(cells):
            cleaned.append(cells)
    if len(cleaned) < 2:
        return None
    header = cleaned[0]
    non_empty_headers = [h for h in header if h]
    if len(non_empty_headers) < 2:
        return None
    # Filter out false-positive Gantt / axis grids (e.g. "1 | 0 Dec to | 18 Dec | 1")
    noise = sum(1 for h in non_empty_headers if len(h) <= 2 or re.match(r"^\d+\s+[A-Z][a-z]{2}\b", h))
    if len(cleaned) <= 3 and noise >= len(non_empty_headers) / 2:
        return None
    # Drop columns that have no values in any data row, preserving shifted headers when PyMuPDF splits cells
    width = max(len(r) for r in cleaned)
    padded = [r + [""] * (width - len(r)) for r in cleaned]
    data_rows = padded[1:]
    has_data = [any(r[i] for r in data_rows) for i in range(width)]
    if not any(has_data):
        return None
    headers = padded[0][:]
    for i in range(width):
        if not has_data[i] and headers[i]:
            for j in (i - 1, i + 1):
                if 0 <= j < width and has_data[j] and not headers[j]:
                    headers[j] = headers[i]
                    break
    keep = [i for i in range(width) if has_data[i]]
    return [[headers[i] for i in keep]] + [[r[i] for i in keep] for r in data_rows]


def _infer_pdf_table_title(page, bbox, header):
    top_y = bbox[1]
    blocks = page.get_text("blocks")
    candidates = []
    for b in blocks:
        x0, y0, x1, y1, txt = b[0], b[1], b[2], b[3], (b[4] or "").strip()
        if not txt or y1 > top_y + 4 or top_y - y1 > 260:
            continue
        lines = [ln.strip() for ln in txt.splitlines() if ln.strip()]
        for ln in reversed(lines):
            if re.match(r"^(https?://|\d+/\d+$|\d{1,2}/\d{1,2}/\d{2,4})", ln):
                continue
            candidates.append((top_y - y1, ln))
    candidates.sort(key=lambda item: item[0])
    # Prefer a short heading (<= 65 chars, not ending with a period) close above the table
    for _dist, line in candidates[:6]:
        if 3 <= len(line) <= 65 and not line.endswith("."):
            return line
    cols = [c for c in header if c]
    low = " ".join(cols).lower()
    if "certification" in low or "credential" in low:
        return "Certifications & Credentials"
    if "field" in low and "detail" in low:
        return "Enterprise & Partnership Brief"
    if "area" in low and "status" in low:
        return "Where We Stand"
    if "due" in low and ("action" in low or "milestone" in low):
        return "Roadmap"
    if "requirement" in low:
        return "Tier Requirements & Gap"
    if "question" in low:
        return "Open Questions"
    if "attachment" in low:
        return "Attachments to Collect"
    if "route" in low and "earn" in low:
        return "Ways to Earn"
    if "week of" in low and "topic" in low:
        return "Training & Enablement Plan"
    return " & ".join(cols[:2]) if cols else "Document Data"


def _clean_pdf_header_only(raw_rows):
    cleaned = []
    for row in raw_rows:
        cells = [re.sub(r"\s+", " ", str(c or "")).strip() for c in row]
        if any(cells):
            cleaned.append(cells)
    if len(cleaned) == 1 and len([c for c in cleaned[0] if c]) >= 2:
        return cleaned[0]
    return None


def _has_heading_above(page, bbox):
    top_y = bbox[1]
    for b in page.get_text("blocks"):
        y1, txt = b[3], (b[4] or "").strip()
        if not txt or y1 > top_y + 4 or top_y - y1 > 120:
            continue
        for ln in txt.splitlines():
            ln = ln.strip()
            if ln and not re.match(r"^(https?://|\d+/\d+$|\d{1,2}/\d{1,2}/\d{2,4})", ln):
                if 3 <= len(ln) <= 65 and not ln.endswith("."):
                    return True
    return False


def _clean_pdf_rows(raw_rows):
    cleaned = []
    for row in raw_rows:
        cells = [re.sub(r"\s+", " ", str(c or "")).strip() for c in row]
        if any(cells):
            cleaned.append(cells)
    return cleaned


def pdf_sections(data, tables, warnings):
    import pymupdf

    pending_tables = []
    stub_header = None
    with pymupdf.open(stream=data, filetype="pdf") as document:
        if document.needs_pass:
            raise ExtractionError("Remove password protection before uploading.")
        if len(document) > MAX_SECTIONS:
            raise ExtractionError(f"PDFs may contain up to {MAX_SECTIONS} pages.")
        for number, page in enumerate(document, 1):
            text = page.get_text(sort=True).strip()
            if len(text) < 25 and page.get_images():
                try:
                    text = page.get_text(textpage=page.get_textpage_ocr(
                        language=os.getenv("OCR_LANGUAGE", "eng"), dpi=160, full=True), sort=True)
                    warnings.append(f"Page {number} contains OCR text. Verify values against the original.")
                except (RuntimeError, OSError) as exc:
                    raise ExtractionError("OCR could not read a scanned page. Check the Tesseract installation.") from exc
            yield f"Page {number}", text
            if len(text) > 25:
                for t_idx, table in enumerate(page.find_tables().tables):
                    raw = table.extract()
                    raw_rows = _clean_pdf_rows(raw)
                    # Handle headerless continuation tables at the top of a page (e.g. Page 2/Page 4 splits)
                    if (
                        t_idx == 0 and table.bbox[1] < 160 and pending_tables and raw_rows
                        and not _has_heading_above(page, table.bbox)
                    ):
                        prev_rows = pending_tables[-1][1]
                        prev_width = len(prev_rows[0])
                        # Filter each continuation row to non-empty cells if PyMuPDF added extra blank cols, or match width
                        norm_rows = []
                        for r in raw_rows:
                            if len(r) == prev_width:
                                norm_rows.append(r)
                            else:
                                non_empty = [c for c in r if c]
                                if len(non_empty) == prev_width:
                                    norm_rows.append(non_empty)
                        if norm_rows and len(norm_rows) == len(raw_rows):
                            prev_hdr = [c.lower() for c in prev_rows[0]]
                            first_hdr = [c.lower() for c in norm_rows[0]]
                            prev_rows.extend(norm_rows[1:] if first_hdr == prev_hdr else norm_rows)
                            continue
                    cleaned = _clean_pdf_table(raw)
                    if not cleaned:
                        hdr = _clean_pdf_header_only(raw)
                        if hdr:
                            stub_header = (_infer_pdf_table_title(page, table.bbox, hdr), [c.lower() for c in hdr])
                        continue
                    cols_norm = [c.lower() for c in cleaned[0]]
                    if stub_header and cols_norm == stub_header[1]:
                        title = stub_header[0]
                        stub_header = None
                    else:
                        title = _infer_pdf_table_title(page, table.bbox, cleaned[0])
                        stub_header = None
                    if pending_tables and [c.lower() for c in pending_tables[-1][1][0]] == cols_norm:
                        pending_tables[-1][1].extend(cleaned[1:])
                    else:
                        pending_tables.append((title, cleaned))
    for title, material in pending_tables:
        yield from table_sections(title, material, tables)


def modern_sections(data, ext, tables):
    if ext == "docx":
        from docx import Document
        document = Document(io.BytesIO(data))
        title, paragraphs = "Introduction", []
        for paragraph in document.paragraphs:
            if paragraph.style and paragraph.style.name.startswith("Heading") and paragraph.text.strip():
                if paragraphs:
                    yield title, "\n".join(paragraphs)
                title, paragraphs = paragraph.text.strip(), [paragraph.text]
            else:
                paragraphs.append(paragraph.text)
        if paragraphs:
            yield title, "\n".join(paragraphs)
        for number, table in enumerate(document.tables, 1):
            yield from table_sections(f"Table {number}", ([c.text for c in row.cells] for row in table.rows), tables)
    elif ext == "xlsx":
        from openpyxl import load_workbook
        book = load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
        try:
            for sheet in book:
                yield from table_sections(sheet.title, sheet.iter_rows(max_col=min(sheet.max_column or 100, 100), values_only=True), tables)
        finally:
            book.close()
    else:
        from pptx import Presentation
        for number, slide in enumerate(Presentation(io.BytesIO(data)).slides, 1):
            yield f"Slide {number}", "\n".join(shape.text for shape in slide.shapes if shape.has_text_frame)
            for index, shape in enumerate(slide.shapes, 1):
                if shape.has_table:
                    yield from table_sections(f"Slide {number}, table {index}",
                                              ([c.text for c in row.cells] for row in shape.table.rows), tables)


def table_sections(title, rows, tables, first_row=1):
    material = []
    for number, row in enumerate(rows, first_row):
        if number > 2001:
            raise ExtractionError("Each table may contain up to 2,000 data rows.")
        if len(row) > 100:
            raise ExtractionError("Each table may contain up to 100 columns.")
        cells = [str(cell) if cell is not None else "" for cell in row]
        if any(cells):
            material.append(cells)
    if not material:
        return
    tables.append({"title": title, "columns": material[0], "rows": material[1:]})
    for start in range(0, len(material), 40):
        block = material[start:start + 40]
        yield f"{title}, rows {start + 1}–{start + len(block)}", "\n".join(" | ".join(row) for row in block)


def extract(data, ext):
    if ext in LEGACY:
        data, ext = convert(data, ext)
        validate_format(data, ext)
    warnings, tables, sources = [], [], []
    if ext == "pdf":
        sections = pdf_sections(data, tables, warnings)
    elif ext in OFFICE:
        sections = modern_sections(data, ext, tables)
    elif ext == "txt":
        lines = decode_text(data).splitlines()
        sections = ((f"Lines {i + 1}–{min(i + 25, len(lines))}", "\n".join(lines[i:i + 25]))
                    for i in range(0, len(lines), 25))
    elif ext == "csv":
        contents = decode_text(data)
        try:
            dialect = csv.Sniffer().sniff(contents[:8192], delimiters=",;\t")
        except csv.Error:
            dialect = "excel"
        sections = table_sections("CSV", csv.reader(io.StringIO(contents), dialect), tables)
    else:
        from PIL import Image
        import pytesseract
        with Image.open(io.BytesIO(data)) as picture:
            if picture.width * picture.height > 30_000_000:
                raise ExtractionError("Images may contain up to 30 megapixels.")
            sections = [("Image", pytesseract.image_to_string(
                picture, lang=os.getenv("OCR_LANGUAGE", "eng"), timeout=45))]
        warnings.append("The extracted text uses OCR. Verify values against the original.")
    total = 0
    for label, text in sections:
        text = text.strip()
        for start in range(0, len(text), 5000):
            snippet = text[start:start + 5000]
            total += len(snippet)
            if total > MAX_TEXT or len(sources) >= MAX_SECTIONS:
                raise ExtractionError("The document exceeds the text processing limit. Split it into smaller files.")
            suffix = f" · part {start // 5000 + 1}" if len(text) > 5000 else ""
            sources.append({"id": f"s{len(sources) + 1}", "label": label + suffix, "text": snippet})
    if not sources:
        raise ExtractionError("No readable text was found.")
    return sources, tables, list(dict.fromkeys(warnings))
