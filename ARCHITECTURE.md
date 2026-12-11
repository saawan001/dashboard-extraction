# Folio — document intelligence

Folio serves a React and TypeScript workspace and a same-origin REST API from FastAPI. Vite builds the frontend, Tailwind handles layout and visual styles, React Router handles browser routes, Zustand holds session and workflow state, and Recharts renders the data-driven visualizations. The browser uploads each file independently. The API validates the format and size, hashes the contents per owner, saves the original in private storage, and commits an Uploaded record. A separate worker claims jobs, extracts source sections, and generates an analysis and a dashboard configuration. SQLite supports local evaluation. PostgreSQL supports concurrent workers through row locking and guarded claims. Storage supports a local volume or a private S3 bucket.

## Data model

| Entity | Main fields and constraints |
| --- | --- |
| User | Unique normalized email, password hash, role, verification, notification preferences |
| Session and account token | Hashed bearer credential, user, expiration, purpose |
| Document | UUID, owner, filename, format, hash, status, work lease, timestamps, unique owner and content hash |
| Analysis | Document ID, extracted sources, structured data, dashboard configuration, revision |
| Access grant | Document ID, recipient email or hashed link, permission, expiration |
| Event | Owner, document ID, actor, event type, timestamp, read status |
| Digest preference | User ID, email cadence, next delivery time, last delivery window |

Each worker claim receives a new lease identifier. Publishing results requires the same identifier, so abandoned or superseded work cannot overwrite a newer result. Users may correct structured extraction with an optimistic revision check. Sharing grants are checked on each request. Admins can see account and operations metadata without automatically receiving document access.

## API and workspace

| Route group | Browser flow |
| --- | --- |
| /api/auth and /api/me | Landing, registration, verification, sign-in, recovery, profile |
| /api/documents | Workspace totals, document search, filters, upload and processing |
| /api/documents/{id} | Dashboard, sources, download, retry, regeneration and correction |
| /api/documents/{id}/chat | Source-cited document questions and comparisons |
| /api/documents/{id}/exports | Executive report and structured exports |
| /api/documents/{id}/shares and /api/shared | Invitations, link access, permission and revocation |
| /api/notifications and /api/admin | Activity and platform operations |

The dashboard renderer consumes typed widgets generated from the extracted data. It only displays sections with evidence. Source references are stable within an extraction revision. Unsupported or conflicting claims belong in the review queue. AI recommendations are displayed separately from cited facts.
