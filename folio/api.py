import hashlib
import io
import re
import secrets
import smtplib
import time
from pathlib import PurePosixPath
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, Depends, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError

from .auth import current, required, session_db
from .db import MAX_UPLOAD, ORIGIN, Activity, Analysis, Document, Grant, PublicDocument, User, log, uid
from .exports import make_export
from .extract import SUPPORTED, ExtractionError, extract as extract_document, validate_format
from .intelligence import analyze, answer, dashboard, normalize_facts
from .services import SMTP, delete_original, digest, notify_email, read_original, send_email, write_original

router = APIRouter(prefix="/api")


class Question(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    compare_id: str | None = Field(default=None, max_length=36)


class Edit(BaseModel):
    revision: int = Field(ge=1)
    facts: list[dict] = Field(max_length=200)


class Share(BaseModel):
    email: EmailStr | None = None
    permission: Literal["viewer", "editor"] = "viewer"
    days: int = Field(default=7, ge=1, le=90)


class Role(BaseModel):
    role: Literal["admin", "user"]


def doc_dict(doc, permission="owner"):
    return {key: getattr(doc, key) for key in ("id", "filename", "extension", "size", "created", "status", "error")} | {
        "permission": permission}


def access(db, doc_id, user, permission="viewer", token=None):
    doc = db.get(Document, doc_id)
    if doc and user and doc.owner_id == user.id:
        return doc, "owner"
    if doc and permission != "owner":
        filters = []
        if user:
            filters.append(Grant.email == user.email)
        if token and len(token) <= 120:
            filters.append(Grant.digest == digest(token))
        if filters:
            match = db.scalar(select(Grant.permission).where(
                Grant.document_id == doc_id, Grant.expires > time.time(), or_(*filters),
                *([Grant.permission == "editor"] if permission == "editor" else []),
            ).order_by(Grant.permission).limit(1))
            if match:
                return doc, match
    raise HTTPException(404, "Document was not found or access expired.")


def get_analysis(db, doc_id):
    value = db.get(Analysis, doc_id)
    if not value:
        raise HTTPException(409, "A dashboard is not available yet.")
    return value


def details(db, doc, permission):
    result = doc_dict(doc, permission)
    data = db.get(Analysis, doc.id)
    if data:
        result |= {"revision": data.revision, "extraction": data.extraction,
                   "dashboard": data.dashboard, "sources": data.sources}
    return result


class PublicChat(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    filename: str = Field(default="document.pdf", max_length=250)
    sources: list[dict] = Field(default_factory=list)
    facts: list[dict] = Field(default_factory=list)


@router.post("/public/chat")
def public_chat(payload: PublicChat):
    from types import SimpleNamespace
    doc_obj = SimpleNamespace(id="public", filename=payload.filename)
    analysis_obj = SimpleNamespace(sources=payload.sources)
    result = answer(payload.question, [(doc_obj, analysis_obj)])
    # Also surface document-grounded team suggestions when asked about suggestions/next steps/teams
    suggestions = []
    if re.search(r"\b(suggest|recommend|team|action|next|improve|gap|risk|pending)\b", payload.question, re.I):
        for f in payload.facts[:12]:
            kind = f.get("kind", "")
            label = f.get("label", "")
            owner = f.get("owner", "")
            due = f.get("due", "")
            status = f.get("status", "")
            if kind in {"milestone", "task", "risk", "opportunity", "decision"} and label:
                who = f" ({owner})" if owner else ""
                when = f" — due {due}" if due else ""
                st = f" [{status}]" if status else ""
                suggestions.append(f"{label}{who}{when}{st}")
    return {**result, "suggestions": suggestions[:6]}


class PublicUpdate(BaseModel):
    extraction: dict
    dashboard: dict


@router.get("/public/documents")
def public_list(db=Depends(session_db)):
    rows = db.scalars(select(PublicDocument).order_by(PublicDocument.updated.desc()).limit(50))
    return [
        {
            "id": r.id,
            "filename": r.filename,
            "extension": r.extension,
            "size": r.size,
            "created": r.created,
            "updated": r.updated,
            "title": (r.extraction or {}).get("title") or r.filename,
            "category": (r.extraction or {}).get("category") or "Document analysis",
        }
        for r in rows
    ]


@router.get("/public/documents/{doc_id}")
def public_get(doc_id: str, db=Depends(session_db)):
    record = db.get(PublicDocument, doc_id)
    if not record:
        raise HTTPException(404, "Saved document not found.")
    return {
        "id": record.id,
        "filename": record.filename,
        "extension": record.extension,
        "size": record.size,
        "created": int(record.created),
        "status": "Completed",
        "permission": "owner",
        "revision": 1,
        "extraction": record.extraction,
        "dashboard": record.dashboard,
        "sources": record.sources,
    }


@router.put("/public/documents/{doc_id}")
def public_update(doc_id: str, payload: PublicUpdate, db=Depends(session_db)):
    record = db.get(PublicDocument, doc_id)
    if not record:
        raise HTTPException(404, "Saved document not found.")
    record.extraction = payload.extraction
    record.dashboard = payload.dashboard
    record.updated = time.time()
    db.commit()
    return {"ok": True, "updated": record.updated}


@router.delete("/public/documents/{doc_id}")
def public_delete(doc_id: str, db=Depends(session_db)):
    record = db.get(PublicDocument, doc_id)
    if not record:
        raise HTTPException(404, "Saved document not found.")
    db.delete(record)
    db.commit()
    return {"ok": True}


@router.post("/public/analyze")
def public_analyze(file: UploadFile = File(...), db=Depends(session_db)):
    filename = PurePosixPath((file.filename or "").replace("\\", "/")).name
    filename = "".join(char for char in filename if char.isprintable())
    extension = filename.rpartition(".")[2].lower()
    if not filename or len(filename) > 250 or extension not in SUPPORTED:
        raise HTTPException(415, "Select a supported PDF, Office, text, CSV or image document.")
    content = file.file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "Documents may be up to 25 MB each.")
    if not content:
        raise HTTPException(422, "The uploaded file is empty.")
    try:
        validate_format(content, extension)
        sources, tables, warnings = extract_document(content, extension)
        extraction = analyze(filename, sources, tables, warnings)
        board = dashboard(extraction)
    except ExtractionError as exc:
        raise HTTPException(422, str(exc)) from exc
    now = time.time()
    record = PublicDocument(
        id=uid(),
        filename=filename,
        extension=extension,
        size=len(content),
        created=now,
        updated=now,
        extraction=extraction,
        dashboard=board,
        sources=sources,
    )
    db.add(record)
    db.commit()
    return {
        "id": record.id,
        "filename": record.filename,
        "extension": record.extension,
        "size": record.size,
        "created": int(record.created),
        "status": "Completed",
        "permission": "owner",
        "revision": 1,
        "extraction": record.extraction,
        "dashboard": record.dashboard,
        "sources": record.sources,
    }


@router.get("/documents")
def documents(q: str = Query("", max_length=150), status: str | None = None,
              limit: int = Query(100, ge=1, le=100), offset: int = Query(0, ge=0),
              user=Depends(required), db=Depends(session_db)):
    criteria = [Document.owner_id == user.id]
    if q:
        criteria.append(Document.filename.icontains(q, autoescape=True))
    if status:
        criteria.append(Document.status == status)
    records = db.scalars(select(Document).where(*criteria).order_by(Document.created.desc()).offset(offset).limit(limit))
    return {"items": [doc_dict(record) for record in records],
            "total": db.scalar(select(func.count()).select_from(Document).where(*criteria))}


@router.get("/workspace")
def stats(user=Depends(required), db=Depends(session_db)):
    values = db.execute(select(Document.status, func.count()).where(Document.owner_id == user.id).group_by(Document.status))
    return dict(values.all())


@router.post("/documents", status_code=202)
def upload(background: BackgroundTasks, file: UploadFile = File(...), user=Depends(required), db=Depends(session_db)):
    filename = PurePosixPath((file.filename or "").replace("\\", "/")).name
    filename = "".join(char for char in filename if char.isprintable())
    extension = filename.rpartition(".")[2].lower()
    if not filename or len(filename) > 250 or extension not in SUPPORTED:
        raise HTTPException(415, "Select a supported PDF, Office, text, CSV or image document.")
    content = file.file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "Documents may be up to 25 MB each.")
    if not content:
        raise HTTPException(422, "The uploaded file is empty.")
    try:
        validate_format(content, extension)
    except ExtractionError as exc:
        raise HTTPException(422, str(exc)) from exc
    sha = hashlib.sha256(content).hexdigest()
    existing_query = select(Document).where(Document.owner_id == user.id, Document.digest == sha)
    existing = db.scalar(existing_query)
    if existing:
        return doc_dict(existing) | {"duplicate": True}
    doc = Document(id=uid(), owner_id=user.id, filename=filename, extension=extension, digest=sha, size=len(content))
    db.add(doc)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(existing_query)
        if existing:
            return doc_dict(existing) | {"duplicate": True}
        raise
    write_original(doc.id, content)
    try:
        log(db, doc, "uploaded", f"{filename} was uploaded.", user.id)
        db.commit()
    except Exception:
        delete_original(doc.id)
        raise
    if user.email_updates:
        background.add_task(notify_email, user.email, "Folio upload received", f"{filename} was uploaded successfully.")
    return doc_dict(doc)


@router.get("/documents/{doc_id}")
def document(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, permission = access(db, doc_id, user)
    return details(db, doc, permission)


@router.get("/documents/{doc_id}/history")
def history(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    events = db.scalars(select(Activity).where(Activity.document_id == doc.id).order_by(Activity.created.desc()).limit(100))
    return [{"kind": item.kind, "message": item.message, "created": item.created} for item in events]


@router.delete("/documents/{doc_id}", status_code=204)
def remove(doc_id: str, background: BackgroundTasks, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "owner")
    log(db, doc, "deleted", f"{doc.filename} was deleted.", user.id)
    db.delete(doc)
    db.commit()
    background.add_task(delete_original, doc_id)


@router.post("/documents/{doc_id}/process", status_code=202)
def process(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "editor")
    queued = db.execute(update(Document).where(Document.id == doc.id, Document.status.in_(["Failed", "Needs Review", "Completed"]))
                        .values(status="Uploaded", error=None, lease=None, lease_until=None))
    if queued.rowcount != 1:
        raise HTTPException(409, "This document is already in the processing queue.")
    log(db, doc, "queued", "A new processing run was requested.", user.id)
    db.commit()
    return doc_dict(doc)


@router.patch("/documents/{doc_id}/extraction")
def edit(doc_id: str, body: Edit, user=Depends(required), db=Depends(session_db)):
    doc, permission = access(db, doc_id, user, "editor")
    stable = db.execute(update(Document).where(
        Document.id == doc.id, Document.status.not_in(["Uploaded", "Processing"]),
    ).values(status=Document.status))
    if stable.rowcount != 1:
        raise HTTPException(409, "Wait for the current processing run to finish before editing.")
    data = get_analysis(db, doc.id)
    try:
        facts = normalize_facts(body.facts, data.sources)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    revised = data.extraction | {"facts": facts}
    changed = db.execute(update(Analysis).where(Analysis.document_id == doc.id, Analysis.revision == body.revision)
                         .values(revision=body.revision + 1, extraction=revised, dashboard=dashboard(revised)))
    if changed.rowcount != 1:
        raise HTTPException(409, "This extraction changed since you opened it. Refresh and try again.")
    log(db, doc, "edited", "Cited extraction was corrected and the dashboard was regenerated.", user.id)
    db.commit()
    return details(db, doc, permission)


@router.post("/documents/{doc_id}/dashboard")
def regenerate_dashboard(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "editor")
    stable = db.execute(update(Document).where(
        Document.id == doc.id, Document.status.not_in(["Uploaded", "Processing"]),
    ).values(status=Document.status))
    if stable.rowcount != 1:
        raise HTTPException(409, "Wait for the current processing run to finish.")
    data = get_analysis(db, doc.id)
    data.dashboard = dashboard(data.extraction)
    log(db, doc, "regenerated", "The dashboard was regenerated from the current extraction.", user.id)
    db.commit()
    return {"message": "Dashboard regenerated."}


@router.post("/documents/{doc_id}/chat")
def chat(doc_id: str, body: Question, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    materials = [(doc, get_analysis(db, doc.id))]
    if body.compare_id and body.compare_id != doc.id:
        second, _ = access(db, body.compare_id, user)
        materials.append((second, get_analysis(db, second.id)))
    return answer(body.question, materials)


def attachment(content, mimetype, filename):
    return Response(content, media_type=mimetype, headers={
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(filename, safe=""),
    })


@router.get("/documents/{doc_id}/download")
def download(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    return attachment(read_original(doc.id), "application/octet-stream", doc.filename)


@router.get("/documents/{doc_id}/preview")
def preview(doc_id: str, page: int = Query(default=1, ge=1), user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    if doc.extension not in {"pdf", "png", "jpg", "jpeg"}:
        raise HTTPException(415, "Open the Sources tab to preview extracted text.")
    content = read_original(doc.id)
    page_count = 1
    try:
        if doc.extension == "pdf":
            import pymupdf

            with pymupdf.open(stream=content, filetype="pdf") as original:
                page_count = len(original)
                if page > page_count:
                    raise HTTPException(404, "This page does not exist in the original document.")
                original_page = original[page - 1]
                scale = min(1.5, 1400 / max(original_page.rect.width, original_page.rect.height, 1))
                result = original_page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False).tobytes("png")
        else:
            from PIL import Image

            if page != 1:
                raise HTTPException(404, "This image has one page.")
            with Image.open(io.BytesIO(content)) as image:
                if image.width * image.height > 30_000_000:
                    raise ValueError("Image is too large.")
                image.thumbnail((1400, 1400))
                output = io.BytesIO()
                image.convert("RGB").save(output, "PNG")
                result = output.getvalue()
    except (ValueError, OSError, RuntimeError, IndexError) as exc:
        raise HTTPException(422, "Unable to generate a preview for this file.") from exc
    return Response(result, media_type="image/png", headers={"X-Folio-Page-Count": str(page_count)})


@router.get("/documents/{doc_id}/exports/{format}")
def export(doc_id: str, format: Literal["pdf", "csv", "xlsx"], user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    content, media_type = make_export(get_analysis(db, doc.id), format)
    return attachment(content, media_type, f"{doc.filename.rsplit('.', 1)[0]}-report.{format}")


@router.post("/documents/{doc_id}/email-report")
def email_report(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user)
    if not SMTP:
        raise HTTPException(503, "Report email is unavailable.")
    content, _ = make_export(get_analysis(db, doc.id), "pdf")
    try:
        send_email(user.email, "Folio executive report", f"Your report for {doc.filename} is attached.", pdf=content)
    except (OSError, smtplib.SMTPException, KeyError) as exc:
        raise HTTPException(502, "Unable to send the report email. Try again later.") from exc
    return {"message": f"Report sent to {user.email}."}


@router.get("/documents/{doc_id}/shares")
def shares(doc_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "owner")
    grants = db.scalars(select(Grant).where(Grant.document_id == doc.id))
    return [{"id": grant.id, "email": grant.email, "permission": grant.permission, "expires": grant.expires} for grant in grants]


@router.post("/documents/{doc_id}/shares", status_code=201)
def share(doc_id: str, body: Share, background: BackgroundTasks, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "owner")
    if not body.email and body.permission == "editor":
        raise HTTPException(422, "Editor access needs a verified recipient email.")
    token = secrets.token_urlsafe(32) if not body.email else None
    grant = Grant(document_id=doc.id, email=body.email.lower() if body.email else None,
                  digest=digest(token) if token else None,
                  permission=body.permission, expires=time.time() + body.days * 86400)
    db.add(grant)
    log(db, doc, "shared", "A dashboard access grant was created.", user.id)
    db.commit()
    url = f"{ORIGIN}/#/shared/{doc.id}/{token}" if token else f"{ORIGIN}/#/document/{doc.id}"
    if body.email and SMTP:
        background.add_task(notify_email, body.email, "Folio dashboard invitation",
                            f"Sign in with this email address to open {doc.filename}:\n{url}")
    return {"id": grant.id, "url": url, "email_configured": bool(SMTP)}


@router.delete("/documents/{doc_id}/shares/{grant_id}", status_code=204)
def revoke(doc_id: str, grant_id: str, user=Depends(required), db=Depends(session_db)):
    doc, _ = access(db, doc_id, user, "owner")
    grant = db.get(Grant, grant_id)
    if not grant or grant.document_id != doc.id:
        raise HTTPException(404, "Access grant was not found.")
    db.delete(grant)
    log(db, doc, "revoked", "A dashboard access grant was revoked.", user.id)
    db.commit()


@router.get("/shared")
def shared_list(user=Depends(required), db=Depends(session_db)):
    grants = db.execute(select(Document, Grant.permission).join(Grant, Grant.document_id == Document.id)
                        .where(Grant.email == user.email, Grant.expires > time.time(), Document.owner_id != user.id)
                        .order_by(Grant.permission, Document.created.desc()))
    result = {}
    for doc, permission in grants:
        result.setdefault(doc.id, doc_dict(doc, permission))
    return list(result.values())


@router.get("/shared/{doc_id}")
def shared_link(doc_id: str, token: str = Header(alias="X-Folio-Share", max_length=120),
                user=Depends(current), db=Depends(session_db)):
    doc, permission = access(db, doc_id, user, token=token)
    result = details(db, doc, permission)
    if "sources" in result:
        result["sources"] = [{"id": source["id"], "label": source["label"]} for source in result["sources"]]
    return result


@router.get("/notifications")
def notifications(user=Depends(required), db=Depends(session_db)):
    rows = db.scalars(select(Activity).where(Activity.owner_id == user.id)
                      .order_by(Activity.created.desc()).limit(100))
    return [{key: getattr(row, key) for key in ("id", "kind", "message", "created", "read", "document_id")} for row in rows]


@router.post("/notifications/read")
def read_notifications(user=Depends(required), db=Depends(session_db)):
    db.execute(update(Activity).where(Activity.owner_id == user.id, Activity.read.is_(False)).values(read=True))
    db.commit()
    return {"message": "All notifications marked as read."}


def admin_user(user=Depends(required)):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access is required.")
    return user


@router.get("/admin")
def admin(user=Depends(admin_user), db=Depends(session_db)):
    accounts = db.scalars(select(User).order_by(User.email).limit(200))
    statuses = db.execute(select(Document.status, func.count()).group_by(Document.status))
    return {"accounts": [{"id": item.id, "email": item.email, "name": item.name, "role": item.role,
                          "verified": item.verified} for item in accounts], "documents": dict(statuses.all())}


@router.patch("/admin/users/{user_id}")
def role(user_id: str, body: Role, user=Depends(admin_user), db=Depends(session_db)):
    subject = db.get(User, user_id)
    if not subject:
        raise HTTPException(404, "Account was not found.")
    if subject.id == user.id:
        raise HTTPException(422, "Use a different administrator to change your role.")
    subject.role = body.role
    db.commit()
    return {"message": "Role updated."}
