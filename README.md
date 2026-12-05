# Kleen Data Room

An Apple-inspired Virtual Data Room (VDR) web application built with **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **SQLite (`node:sqlite`)**, and **Google Drive API v3 (`drive.readonly`)**.

## Key Capabilities
- **Read-Only Google Drive Mirroring:** Connects to a designated Google Drive folder (`GOOGLE_DRIVE_ROOT_FOLDER_ID`) via Service Account, OAuth 2.0, or API Key and mirrors its exact folder hierarchy, subfolders, filenames (including mixed Arabic/English RTL/LTR), sizes, and file streams into the Data Room.
- **Apple Software Aesthetic (macOS HIG):** Adaptive Light & Dark appearances, frosted-glass navigation rails (`backdrop-filter`), tabular numbers, and Finder/Preview-inspired UX.
- **Kleen Viewer:** Built-in PDF/document viewer with configurable diagonal/grid/corner dynamic watermarks, Fence View privacy slit, Zoom/Rotate/Page jumper, In-Document Search, Thumbnails, Outline, and Private/Shared Notes.
- **Enterprise VDR Suite:**
  - `Dashboard` (`Activity` & `Documents` analytics, Export & Subscribe)
  - `Documents` (`All`, `Notes`, `External links`, `Signatures`, Quick Access, `View as` group preview, `Project index` XLSX export, `Rebuild index`)
  - `Participants` & `Permissions` (7-level cumulative segmented permissions matrix + `Set permissions by file type`)
  - `Q&A` & `Due diligence checklist`
  - `Reports` (`Activity log`, `Documents overview`, `Engagement matrix`, `Data storage`, `Permissions log`, `Subscriptions`)
  - `Settings` (`General`, `Google Drive Sync`, `Branding`, `Documents`, `Labels`, `Terms of access` NDA gate, `Watermarks`, `Security`, `AI tools`, `Integrations`)
  - `Project archiving` & `Recycle bin`

## Quick Start

```bash
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`. The database schema is created automatically on first launch.

### First administrator
On an empty database no accounts exist. Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (min 12 chars) before the first launch to create the initial administrator, then remove `SEED_ADMIN_PASSWORD` from the environment.

## Connecting Your Real Google Drive Folder
1. Sign in as Administrator and go to **Settings → Google Drive Sync**.
2. Paste your Google Drive Folder URL or Folder ID.
3. Choose an authentication mode (`Service Account JSON`, `OAuth 2.0`, or `API Key`).
4. Click **Save & Sync Now** — Kleen Data Room mirrors your Drive folder in strict **Read-Only Mode** (`drive.readonly`).

See [PROMPT.md](./PROMPT.md) for the full product and interaction specification.

## Security policies (Settings → Security)
- **Allowed email domains / IP addresses (CIDR)**: enforced at sign-in, invitation acceptance and on every request. Saving a list that would lock out the current admin is rejected.
- **2-step verification / Email verification**: a 6-digit code is emailed at sign-in (needs `SMTP_USER` / `SMTP_PASS`). Email verification only prompts on devices not trusted in the last 30 days.
- Invited users have no password at all: they cannot sign in until they choose their own (min 10 chars) through the invite link.

## Development
```bash
npm run typecheck && npm run lint && npm test
```
CI (`.github/workflows/ci.yml`) runs the same checks plus `npm run build` on every push.

## Sign-in protection
Five failed sign-in attempts (per email and per IP) lock sign-in for 15 minutes.

## Welcome quote
After every successful sign-in a popup shows the verified quote (see `src/lib/quotes.ts`) with the author's portrait. Only add quotes whose wording and attribution are documented in the author's own writing.

## Document viewer and file mirror
- **Bytes**: `/api/documents/[id]/file` streams a document with HTTP Range support. Bytes are read in 2 MB chunks from a mirror: instance memory → **Netlify Blobs** (store `kleen-drive-mirror`, persistent, same region as the functions) → Google Drive (Range request). A chunk fetched from Drive is written back to Blobs, so each file is downloaded from Drive once; later opens by anyone are served from Blobs. Chunks are keyed by the file's Drive modified time, and Drive sync deletes the copies of files that were removed or edited.
- **Pre-mirroring**: after a Drive sync (and every few hours while an administrator is signed in) the browser asks the server to mirror every file (`/api/documents/[id]/warm`), so even a first open is served from Blobs. Hovering a file in the list mirrors it too.
- **Rendering**: PDFs (and Google Docs/Sheets/Slides, exported to PDF) use the browser's PDF viewer; Word `.docx` is rendered in the page with `docx-preview`; Excel `.xlsx/.xlsm` is parsed in a Web Worker with ExcelJS and shown as a styled grid with sheet tabs (fonts, fills, borders, number formats, merged cells, column widths, RTL sheets). Legacy `.doc/.xls`, PowerPoint and other types show a "use Download" message.
- **Google Drive access** uses the REST API directly (`src/lib/google-drive-rest.ts`, tokens cached in memory) instead of the `googleapis` package.
- **Local testing without Drive**: `KLEEN_DEV_FILES_DIR=/path/to/files` serves each node's `driveFileId` from that folder (ignored in production unless `KLEEN_ALLOW_DEV_FILES` is also set).
