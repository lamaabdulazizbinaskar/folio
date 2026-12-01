# Submission: Folio (lightweight collaborative document editor)

<!-- TODO: add the video link (VIDEO_URL.txt) and the Google Drive folder link, then delete this comment. -->

| | |
|---|---|
| **Live app** | https://folio-5fzf.onrender.com (first load after idle can take ~30–50 s on the free tier) |
| **Walkthrough video** | see `VIDEO_URL.txt` |
| **Google Drive folder** | `https://drive.google.com/…` |

## Test accounts (password `demo1234`)

| Email | Role in the demo |
|---|---|
| `alice@example.com` | Owner of "Welcome to Folio" (shared with Bob and Carol) |
| `bob@example.com` | **Editor** on Alice's document |
| `carol@example.com` | **Viewer** on Alice's document |

The login page has one-click buttons for each account. Use two browser windows (one normal, one private) to see sharing and the conflict warning.

## What's included

| Path | Contents |
|---|---|
| `server/` | Node + Express API: auth, documents, sharing, import, storage adapter |
| `client/` | React + TipTap frontend |
| `tests/` | API integration tests + fixture files (`.md`, `.docx`) |
| `README.md` | Features, local setup, deployment, project structure, limitations |
| `docs/ARCHITECTURE.md` | Architecture note: priorities, decisions, trade-offs, next steps |
| `docs/AI_WORKFLOW.md` | AI tools used, where they sped things up, what was changed or rejected, how it was verified |
| `docs/screenshots/` | Screenshots of the main flows |
| `VIDEO_URL.txt` | Link to the 3–5 minute walkthrough |
| `render.yaml` | Deployment config (Render Blueprint) |
| `.github/workflows/ci.yml` | CI: runs tests and the build on every push |
| `package.json`, `package-lock.json`, `vite.config.js`, `.env.example` | Build and config |

`node_modules/`, `dist/` and the local database are left out. `npm install` restores them.

## Status

**Working end to end**
- Create, rename, edit, autosave, reopen and delete documents, with formatting preserved
- Bold, italic, underline, strikethrough, headings 1–3, bulleted and numbered lists, quotes, undo/redo
- Import .txt, .md and .docx files (up to 5 MB) as new documents
- Sharing by email with *Can edit* / *View only*, changing roles, removing access; owned and shared lists kept separate
- Conflict detection on simultaneous saves, plus automatic refresh of other people's changes while idle
- Persistence in Postgres (production) or SQLite (local)
- 28 passing tests (14 tests × 2 storage engines)

**Incomplete / intentionally out of scope**
- No real-time co-editing (edits are conflict-checked, not merged)
- No sign-up or password reset (accounts are seeded)
- No version history, comments or export
- Images and tables from .docx files are not kept

**Next 2–4 hours:** version history with restore, export to Markdown/PDF, a "who's viewing" indicator, login rate limiting plus an end-to-end Playwright test. Details are in `docs/ARCHITECTURE.md`.

## Run locally

```bash
npm install
npm run dev      # open http://localhost:5173
npm test
```
