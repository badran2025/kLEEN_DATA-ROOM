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
After every successful sign-in a popup shows one of 10 verified quotes (see `src/lib/quotes.ts`) with the author's portrait. Only add quotes whose wording and attribution are documented in the author's own writing.
