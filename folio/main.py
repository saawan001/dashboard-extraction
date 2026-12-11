from contextlib import asynccontextmanager
from threading import Lock
import time

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, text

from . import api, auth
from .db import MAX_UPLOAD, ORIGIN, ROOT, Session, User, init

WEB = ROOT / "web" / "dist"
auth_buckets = {}
auth_guard = Lock()


@asynccontextmanager
async def lifespan(app):
    init()
    yield


app = FastAPI(title="Folio API", version="0.1.0", lifespan=lifespan,
              docs_url=None, redoc_url=None)
app.include_router(auth.router)
app.include_router(api.router)
app.mount("/assets", StaticFiles(directory=WEB / "assets", check_dir=False), name="assets")


@app.middleware("http")
async def policy(request: Request, next_route):
    path = request.url.path
    problem = None
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        host = request.headers.get("x-forwarded-host") or request.headers.get("host")
        same_host = bool(origin and host and origin.split("://", 1)[-1].split("/", 1)[0] == host)
        size = request.headers.get("content-length", "0")
        limit = MAX_UPLOAD + 64 * 1024 if path in {"/api/documents", "/api/public/analyze"} else 2 * 1024 * 1024
        if origin and origin != ORIGIN and not same_host or request.headers.get("sec-fetch-site") == "cross-site":
            problem = (403, "This request must come from the Folio workspace.")
        elif not size.isascii() or not size.isdigit() or len(size) > 12 or int(size) > limit:
            problem = (413, "The request exceeds the upload limit.")
        elif request.headers.get("transfer-encoding"):
            problem = (411, "Send the request with a Content-Length header.")
        elif not origin and request.cookies.get(auth.COOKIE) and request.headers.get("x-folio-client") != "1":
            problem = (403, "Authenticated API writes require the X-Folio-Client header.")
        elif path.startswith("/api/auth/"):
            now = int(time.time()) // 60
            key = request.client.host if request.client else "unknown"
            with auth_guard:
                expired = [address for address, (minute, _) in auth_buckets.items() if minute < now]
                for address in expired:
                    del auth_buckets[address]
                _, count = auth_buckets.get(key, (now, 0))
                if count >= 25:
                    problem = (429, "Too many account requests. Try again in a minute.")
                else:
                    auth_buckets[key] = (now, count + 1)
    response = (JSONResponse({"detail": problem[1]}, status_code=problem[0])
                if problem else await next_route(request))
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    )
    if path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    with Session() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok"}


@app.get("/", include_in_schema=False)
def index():
    entry = WEB / "index.html"
    if not entry.is_file():
        return JSONResponse({"detail": "Build the React frontend with npm run build in web/."}, status_code=503)
    return FileResponse(entry)


def promote(email):
    init()
    with Session.begin() as db:
        user = db.scalar(select(User).where(User.email == email.lower(), User.verified.is_(True)))
        if user is None:
            raise SystemExit("Register and verify the account first.")
        user.role = "admin"


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--promote", required=True, metavar="EMAIL")
    promote(parser.parse_args().promote)
