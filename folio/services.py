import hashlib
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from pathlib import Path

from .db import DATA

logger = logging.getLogger(__name__)
BUCKET = os.getenv("S3_BUCKET")
SMTP = os.getenv("SMTP_HOST")


def digest(value: str):
    return hashlib.sha256(value.encode()).hexdigest()


def s3():
    import boto3
    return boto3.client("s3", endpoint_url=os.getenv("S3_ENDPOINT_URL"))


def write_original(key, content):
    if BUCKET:
        s3().put_object(Bucket=BUCKET, Key=key, Body=content,
                        ContentType="application/octet-stream")
    else:
        directory = DATA / "originals"
        directory.mkdir(parents=True, exist_ok=True)
        with (directory / key).open("xb") as file:
            file.write(content)


def read_original(key):
    if BUCKET:
        with s3().get_object(Bucket=BUCKET, Key=key)["Body"] as stream:
            return stream.read()
    return (DATA / "originals" / key).read_bytes()


def delete_original(key):
    if BUCKET:
        s3().delete_object(Bucket=BUCKET, Key=key)
    else:
        (DATA / "originals" / key).unlink(missing_ok=True)


def send_email(recipient, subject, body, pdf=None):
    if not SMTP:
        return False
    message = EmailMessage()
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    if pdf is not None:
        message.add_attachment(pdf, maintype="application", subtype="pdf", filename="report.pdf")
    context = ssl.create_default_context()
    if os.getenv("SMTP_SSL") == "1":
        client = smtplib.SMTP_SSL(SMTP, int(os.getenv("SMTP_PORT", "465")), timeout=10, context=context)
    else:
        client = smtplib.SMTP(SMTP, int(os.getenv("SMTP_PORT", "587")), timeout=10)
    with client:
        if os.getenv("SMTP_SSL") != "1":
            client.starttls(context=context)
        if os.getenv("SMTP_USER"):
            client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        client.send_message(message)
    return True


def notify_email(recipient, subject, body):
    try:
        send_email(recipient, subject, body)
    except (OSError, smtplib.SMTPException, KeyError):
        logger.warning("Failed to deliver %s email", subject)
