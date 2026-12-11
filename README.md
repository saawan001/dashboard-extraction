# Folio

Folio turns uploaded business documents into source-linked dashboards. The workspace supports private accounts, concurrent uploads, document review, cited chat and comparison, expiring viewer links, email invitations with viewer or editor permissions, and CSV, XLSX, and PDF exports.

## Run locally on Windows

Use Python 3.11 or later and Node.js 22.12 or later. The frontend uses React with TypeScript, Tailwind CSS, Zustand, React Router, and Recharts. FastAPI serves the compiled Vite assets.

Build the frontend from PowerShell in the project directory.

~~~powershell
npm.cmd --prefix web ci
npm.cmd --prefix web run build
~~~

Then install the Python dependencies and start the API.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:FOLIO_DEV_LINKS = "1"
.\.venv\Scripts\python.exe -m uvicorn folio.main:app --host 127.0.0.1 --port 8000
```

In a second PowerShell terminal in this directory, start the worker.

```powershell
.\.venv\Scripts\python.exe -m folio.worker
```

Open http://127.0.0.1:8000, create your account, and open the verification link displayed on the registration screen. Sign in and upload a document. SQLite and local file storage are used by default. Keep both processes running while uploading and processing. To promote a verified account, run `.\.venv\Scripts\python.exe -m folio.main --promote account@example.com`.

For hot reload, leave FastAPI running on port 8000 and use `npm.cmd --prefix web run dev`. Open http://127.0.0.1:5173. Vite proxies API requests to FastAPI. Use the FastAPI URL to complete email and Google authentication redirects. The Vite port must remain 5173 for the local proxy configuration.

To enable OCR, install Tesseract with the desired language packs and expose it on PATH. Set `TESSDATA_PREFIX` to the language data directory for scanned PDFs. Install LibreOffice for legacy DOC, XLS, and PPT, and add `soffice` to PATH or set `SOFFICE` to its full executable path. Docker includes both tools.

## PostgreSQL and container setup

Copy `.env.example` to `.env` and fill in both PostgreSQL credentials. Run `docker compose up --build`. Compose binds the web service to the local machine and starts the worker after the health check. Use a shared originals volume or a private S3 bucket if the worker and web service run on different hosts.

## Integrations

| Service | Variables |
| --- | --- |
| AI extraction and document chat | Set `LLM_API_KEY` for the worker and web process. Optionally set `LLM_MODEL` and `LLM_BASE_URL` for an OpenAI-compatible endpoint that supports JSON mode. Without a key, processing and chat use deterministic extraction and passage search. |
| Google sign-in | Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Register `APP_ORIGIN/api/auth/google/callback` as the redirect URI. |
| Email | Set `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM`. Set `SMTP_USER` and `SMTP_PASSWORD` for authenticated SMTP or `SMTP_SSL=1` for implicit TLS. |
| Object storage | Set `S3_BUCKET` and optionally `S3_ENDPOINT_URL`. Use the AWS credential provider chain and restrict the deployment identity to the Folio bucket. |

Use HTTPS and set `APP_ORIGIN` to the public origin for deployment. Turn off `FOLIO_DEV_LINKS`, configure SMTP, enforce upload limits and shared rate limits at the edge, and isolate worker processes at the infrastructure level. Back up PostgreSQL and original files together. The checked-in Compose configuration is a local starting point. Hosting, provider credentials, operational monitoring, schema migration automation, and a production security review are deployment work.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data model, API groups, and workspace flow. Run the integration check with `.\.venv\Scripts\python.exe -m unittest discover -s tests`.
