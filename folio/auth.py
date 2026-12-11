import os
import secrets
import time
from typing import Literal
from urllib.parse import urlencode

import httpx
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from .db import ORIGIN, SECURE, Credential, DigestPreference, Session, User
from .services import SMTP, digest, notify_email, send_email

router = APIRouter(prefix="/api")
PASSWORDS = PasswordHasher()
DUMMY_HASH = PASSWORDS.hash(secrets.token_urlsafe(24))
DEV_LINKS = os.getenv("FOLIO_DEV_LINKS") == "1" and ORIGIN in {
    "http://127.0.0.1:8000", "http://localhost:8000"
}
GOOGLE_ID = os.getenv("GOOGLE_CLIENT_ID")
GOOGLE_SECRET = os.getenv("GOOGLE_CLIENT_SECRET")
COOKIE = "folio_session"


class EmailInput(BaseModel):
    email: EmailStr


class Login(EmailInput):
    password: str = Field(max_length=256)


class Register(EmailInput):
    name: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=12, max_length=256)


class TokenInput(BaseModel):
    token: str = Field(min_length=20, max_length=120)


class Reset(TokenInput):
    password: str = Field(min_length=12, max_length=256)


class Profile(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email_updates: bool
    digest: Literal["off", "daily", "weekly"] | None = None


def session_db():
    with Session() as db:
        yield db


def lookup(db, email):
    return db.scalar(select(User).where(User.email == email.lower()))


def public_user(user, db):
    preference = db.get(DigestPreference, user.id)
    return {"id": user.id, "name": user.name, "email": user.email,
            "role": user.role, "verified": user.verified, "email_updates": user.email_updates,
            "digest": preference.cadence if preference else "off"}


def issue(db, user, purpose, seconds):
    token = secrets.token_urlsafe(32)
    db.add(Credential(digest=digest(token), user_id=user.id, purpose=purpose,
                      expires=time.time() + seconds))
    return token


def credential(db, token, purpose):
    if not token or len(token) > 120:
        return None
    record = db.get(Credential, digest(token))
    if record and record.purpose == purpose and record.expires > time.time():
        return record
    return None


def current(request: Request, db=Depends(session_db)):
    record = credential(db, request.cookies.get(COOKIE), "session")
    if record:
        user = db.get(User, record.user_id)
        if user and user.verified:
            return user
    return None


def required(user=Depends(current)):
    if user is None:
        raise HTTPException(401, "Sign in to continue.")
    return user


def establish(db, user, response):
    lifetime = 7 * 86400
    cookie = issue(db, user, "session", lifetime)
    db.commit()
    response.set_cookie(COOKIE, cookie, max_age=lifetime, httponly=True, secure=SECURE,
                        samesite="lax", path="/")


def clean_name(name):
    if not name.strip():
        raise HTTPException(422, "Enter a display name.")
    return name.strip()


def account_link(db, user, purpose):
    deadline = 86400 if purpose == "verify" else 1800
    db.execute(delete(Credential).where(Credential.user_id == user.id, Credential.purpose == purpose))
    token = issue(db, user, purpose, deadline)
    db.commit()
    return f"{ORIGIN}/#/{purpose}/{token}"


def deliver_link(background, user, purpose, link, welcome=False):
    if SMTP:
        subject = "Welcome to Folio — verify your email" if welcome else (
            "Verify your Folio email" if purpose == "verify" else "Reset your Folio password")
        background.add_task(notify_email, user.email, subject, f"Open this one-time link:\n{link}")
    return {"development_link": link} if DEV_LINKS else {}


@router.get("/auth/config")
def config():
    return {"google": bool(GOOGLE_ID and GOOGLE_SECRET), "email": bool(SMTP),
            "development_links": DEV_LINKS}


@router.post("/auth/register", status_code=201)
def register(body: Register, background: BackgroundTasks, db=Depends(session_db)):
    if not SMTP and not DEV_LINKS:
        raise HTTPException(503, "Account email is unavailable. Contact the workspace administrator.")
    user = User(email=body.email.lower(), name=clean_name(body.name), password=PASSWORDS.hash(body.password))
    db.add(user)
    try:
        db.flush()
        link = account_link(db, user, "verify")
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "An account already exists. Sign in or reset your password.") from exc
    return {"message": "Open the verification link to activate your account.",
            **deliver_link(background, user, "verify", link, welcome=True)}


@router.post("/auth/verify")
def verify(body: TokenInput, db=Depends(session_db)):
    record = credential(db, body.token, "verify")
    if not record:
        raise HTTPException(400, "This verification link is invalid or expired.")
    user = db.get(User, record.user_id)
    claimed = db.execute(delete(Credential).where(Credential.digest == record.digest))
    if claimed.rowcount != 1:
        raise HTTPException(400, "This verification link has already been used.")
    user.verified = True
    db.commit()
    return {"message": "Email verified. You can sign in now."}


@router.post("/auth/login")
def login(body: Login, response: Response, db=Depends(session_db)):
    user = lookup(db, body.email)
    try:
        valid = PASSWORDS.verify(user.password if user and user.password else DUMMY_HASH, body.password)
    except VerificationError:
        valid = False
    if not user or not user.password or not valid:
        raise HTTPException(401, "Email or password is incorrect.")
    if not user.verified:
        raise HTTPException(403, "Verify your email before signing in.")
    if PASSWORDS.check_needs_rehash(user.password):
        user.password = PASSWORDS.hash(body.password)
    establish(db, user, response)
    return public_user(user, db)


@router.post("/auth/logout")
def logout(request: Request, response: Response, db=Depends(session_db)):
    record = credential(db, request.cookies.get(COOKIE), "session")
    if record:
        db.delete(record)
        db.commit()
    response.delete_cookie(COOKIE, path="/", secure=SECURE, httponly=True, samesite="lax")
    return {"message": "Signed out."}


@router.post("/auth/forgot")
@router.post("/auth/resend")
def request_link(body: EmailInput, request: Request, background: BackgroundTasks, db=Depends(session_db)):
    user = lookup(db, body.email)
    purpose = "reset" if request.url.path.endswith("/forgot") else "verify"
    result = {}
    if user and (purpose == "reset" and user.verified or purpose == "verify" and not user.verified):
        result = deliver_link(background, user, purpose, account_link(db, user, purpose))
    return {"message": "If the account is eligible, a link has been issued.", **result}


@router.post("/auth/reset")
def reset(body: Reset, db=Depends(session_db)):
    record = credential(db, body.token, "reset")
    if not record:
        raise HTTPException(400, "This reset link is invalid or expired.")
    user = db.get(User, record.user_id)
    claimed = db.execute(delete(Credential).where(Credential.digest == record.digest))
    if claimed.rowcount != 1:
        raise HTTPException(400, "This reset link has already been used.")
    user.password = PASSWORDS.hash(body.password)
    db.execute(delete(Credential).where(Credential.user_id == user.id, Credential.purpose.in_(["session", "reset"])))
    db.commit()
    return {"message": "Password updated. Sign in with your new password."}


@router.get("/auth/google")
def google_login():
    if not GOOGLE_ID or not GOOGLE_SECRET:
        raise HTTPException(503, "Google sign-in has not been configured.")
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    query = urlencode({"client_id": GOOGLE_ID, "redirect_uri": ORIGIN + "/api/auth/google/callback",
                       "response_type": "code", "scope": "openid email profile", "state": state,
                       "nonce": nonce, "prompt": "select_account"})
    response = RedirectResponse("https://accounts.google.com/o/oauth2/v2/auth?" + query)
    response.set_cookie("folio_oauth", f"{state}.{nonce}", max_age=600, secure=SECURE, httponly=True,
                        samesite="lax", path="/api/auth/google")
    return response


@router.get("/auth/google/callback")
def google_callback(request: Request, state: str = "", code: str = "", db=Depends(session_db)):
    from google.auth import exceptions
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token

    saved_state, _, nonce = request.cookies.get("folio_oauth", "").partition(".")
    if not GOOGLE_ID or not GOOGLE_SECRET or not code or not state or not secrets.compare_digest(state, saved_state):
        return RedirectResponse("/#/login?google=failed")
    try:
        token_response = httpx.post("https://oauth2.googleapis.com/token",
                                    data={"client_id": GOOGLE_ID, "client_secret": GOOGLE_SECRET,
                                          "code": code, "redirect_uri": ORIGIN + "/api/auth/google/callback",
                                          "grant_type": "authorization_code"}, timeout=15)
        token_response.raise_for_status()
        claims = id_token.verify_oauth2_token(token_response.json()["id_token"],
                                              google_requests.Request(), GOOGLE_ID)
        if not claims.get("email_verified") or not nonce or claims.get("nonce") != nonce:
            raise ValueError("Unverified account or token")
        user = db.scalar(select(User).where(User.google_sub == claims["sub"]))
        if user is None:
            if lookup(db, claims["email"]):
                return RedirectResponse("/#/login?google=existing")
            user = User(email=claims["email"].lower(), name=claims.get("name", "Folio user")[:100],
                        verified=True, google_sub=claims["sub"])
            db.add(user)
            db.flush()
        response = RedirectResponse("/#/workspace")
        response.delete_cookie("folio_oauth", path="/api/auth/google")
        establish(db, user, response)
        return response
    except (httpx.HTTPError, exceptions.GoogleAuthError, IntegrityError, ValueError, KeyError):
        return RedirectResponse("/#/login?google=failed")


@router.get("/auth/session")
def session(user=Depends(current), db=Depends(session_db)):
    return public_user(user, db) if user else None


@router.get("/me")
def me(user=Depends(required), db=Depends(session_db)):
    return public_user(user, db)


@router.patch("/me")
def profile(body: Profile, user=Depends(required), db=Depends(session_db)):
    user.name = clean_name(body.name)
    user.email_updates = body.email_updates
    if body.digest is not None:
        preference = db.get(DigestPreference, user.id)
        if body.digest == "off" and preference:
            db.delete(preference)
        elif body.digest != "off" and (preference is None or preference.cadence != body.digest):
            now = time.time()
            db.merge(DigestPreference(user_id=user.id, cadence=body.digest, last_at=now,
                                      next_at=now + (86400 if body.digest == "daily" else 604800)))
    db.commit()
    return public_user(user, db)
