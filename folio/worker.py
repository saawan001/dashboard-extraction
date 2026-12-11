import logging
import time

from sqlalchemy import and_, or_, select, update

from .db import ORIGIN, Activity, Analysis, DigestPreference, Document, Session, User, init, log, uid
from .extract import ExtractionError, extract
from .intelligence import analyze, dashboard
from .services import SMTP, notify_email, read_original, send_email

logger = logging.getLogger(__name__)


def reclaimable(now):
    return or_(Document.status == "Uploaded",
               and_(Document.status == "Processing", Document.lease_until < now))


def work_once():
    now = time.time()
    with Session.begin() as db:
        record = db.scalar(select(Document).where(reclaimable(now)).order_by(Document.created)
                           .limit(1).with_for_update(skip_locked=True))
        if record is None:
            return False
        lease = uid()
        claimed = db.execute(update(Document).where(Document.id == record.id, reclaimable(now))
                             .values(status="Processing", lease=lease, lease_until=now + 3600, error=None))
        if claimed.rowcount != 1:
            return True
        doc_id, name, ext = record.id, record.filename, record.extension
        log(db, record, "processing", f"Processing started for {name}.")

    try:
        sources, tables, warnings = extract(read_original(doc_id), ext)
        structured = analyze(name, sources, tables, warnings)
        config = dashboard(structured)
        status = "Needs Review" if structured["warnings"] else "Completed"
        error = None
    except ExtractionError as exc:
        logger.info("Document %s requires a new processing attempt: %s", doc_id, exc)
        status = "Failed"
        error = str(exc)
    except Exception:
        logger.exception("Unable to process document %s", doc_id)
        status = "Failed"
        error = "Unable to read this document. Check the file and retry."

    with Session.begin() as db:
        finished = db.execute(update(Document).where(Document.id == doc_id, Document.lease == lease)
                              .values(status=status, error=error, lease=None, lease_until=None))
        if finished.rowcount != 1:
            return True
        record = db.get(Document, doc_id)
        if status != "Failed":
            previous = db.get(Analysis, doc_id)
            db.merge(Analysis(document_id=doc_id, revision=previous.revision + 1 if previous else 1,
                              sources=sources, extraction=structured, dashboard=config))
        message = f"{name}: {status}." if status == "Failed" else f"Dashboard ready for {name} · {status}."
        log(db, record, status.lower().replace(" ", "_"), message)
        user = db.get(User, record.owner_id)
    if user.email_updates and user.verified:
        notify_email(user.email, "Folio document update", message)
    return True


def send_due_digest():
    if not SMTP:
        return
    now = time.time()
    with Session.begin() as db:
        preference = db.scalar(select(DigestPreference).where(DigestPreference.next_at <= now)
                               .order_by(DigestPreference.next_at).limit(1).with_for_update(skip_locked=True))
        if not preference:
            return
        claimed = db.execute(update(DigestPreference).where(
            DigestPreference.user_id == preference.user_id, DigestPreference.next_at <= now,
        ).values(next_at=now + 300))
        if claimed.rowcount != 1:
            return
        user = db.get(User, preference.user_id)
        rows = db.scalars(select(Activity.message).where(Activity.owner_id == user.id,
                          Activity.created > preference.last_at, Activity.created <= now,
                          Activity.kind.in_(["uploaded", "completed", "needs_review", "failed"]))
                          .order_by(Activity.created.desc()).limit(25)).all()
    if rows and user.verified:
        content = "\n".join(rows)
        send_email(user.email, "Your Folio document summary", f"{content}\n\nOpen your workspace: {ORIGIN}/#/workspace")
    with Session.begin() as db:
        db.execute(update(DigestPreference).where(DigestPreference.user_id == user.id,
                   DigestPreference.next_at == now + 300).values(last_at=now,
                   next_at=now + (86400 if preference.cadence == "daily" else 604800)))


def main():
    logging.basicConfig(level=logging.INFO)
    init()
    while True:
        try:
            send_due_digest()
            if not work_once():
                time.sleep(1)
        except Exception:
            logger.exception("Worker operation failed")
            time.sleep(3)


if __name__ == "__main__":
    main()
