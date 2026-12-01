# Folio: a lightweight collaborative document editor

Folio is a small full-stack document editor inspired by Google Docs. You can create documents, format them, import files, and share them with other people as **editors** or **viewers**.

- **Live app:** https://folio-5fzf.onrender.com (free tier: the first load after ~15 min idle can take 30–50 s)
- **Demo accounts** (password `demo1234` for all three):

| Account | Email | What it shows |
|---|---|---|
| Alice Owner | `alice@example.com` | Owns "Welcome to Folio", which is shared with Bob and Carol |
| Bob Editor | `bob@example.com` | Can edit Alice's document; owns "Weekly sync – notes" |
| Carol Viewer | `carol@example.com` | View-only access to Alice's document |

The login page has one-click buttons for each account. To test sharing, open the app in two browsers (or a normal and a private window) and sign in as two different users.

---

## What works end to end

| Area | What you can do |
|---|---|
| **Documents** | Create, rename (click the title), edit, delete (owner only), and reopen. Documents are listed under *Owned by me* and *Shared with me*. |
| **Rich text** | Bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quotes, undo/redo, and clear formatting. Keyboard shortcuts work (Ctrl/⌘+B/I/U, Ctrl/⌘+S). Arabic and other RTL paragraphs align automatically. |
| **Saving** | Autosave runs 0.8 s after you stop typing. A status line shows *Saving… / All changes saved / Can't reach the server — retrying…*. You get a warning before closing a tab with unsaved changes. |
| **Concurrent edits** | Each save carries the version it was based on. If someone else saved in between, the save is rejected (HTTP 409) rather than silently overwriting. You can then choose **Load their version** or **Overwrite with mine**. While you have no unsaved changes, the editor checks for other people's changes every 10 s and loads them. |
| **File import** | Turn a **.txt, .md or .docx** file (up to **5 MB**) into a new document, by drag-and-drop or *browse*. Headings, bold/italic and lists are kept. Images in .docx files are dropped, and table cells become paragraphs (you get a notice when this happens). Other file types are rejected with a clear message. |
| **Sharing** | The owner shares by email as *Can edit* or *View only*, can change a person's role, and can remove access. Viewers get a read-only editor. People without access get "Document not available", the same response as for a document that doesn't exist. |
| **Persistence** | Documents, titles, formatting and sharing are stored in SQLite (local) or Postgres (production). |

Supported upload types and limits appear in the UI (on the home page import box) and in this README.

---

## Run it locally

**Requirements:** Node.js 20 or newer (22 recommended).

```bash
npm install
npm run dev
```

Then open **http://localhost:5173** and sign in with a demo account.

`npm run dev` starts the API on port 3000 (it restarts on changes) and the Vite dev server on port 5173, which proxies `/api` to the API. On first run the database is created at `./data/folio.db` and filled with the demo accounts and sample documents.

Other commands:

```bash
npm test              # run the automated tests (SQLite and Postgres engines)
npm run build         # build the frontend into ./dist
npm start             # serve API and built frontend together on http://localhost:3000
```

To reset the local data, stop the server and delete the `data/` folder.

> `.npmrc` sets `ignore-scripts=true`. The only package with an install script is `better-sqlite3`, and it already ships prebuilt binaries for macOS, Windows and Linux. Skipping the script means `npm install` never needs a C++ toolchain.

### Configuration (environment variables, all optional locally)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DATABASE_URL` | *(empty)* | A `postgres://…` URL switches storage to Postgres; otherwise SQLite is used |
| `SQLITE_FILE` | `./data/folio.db` | SQLite file location |
| `SESSION_SECRET` | random per start | Signs session cookies. **Required** when `NODE_ENV=production` |
| `DEMO_PASSWORD` | `demo1234` | Password given to the seeded accounts (only on an empty database) |

---

## Deploy (free: Render + Neon)

The app deploys as **one Node web service**: the API also serves the built frontend. Data lives in a free Postgres database, so it survives restarts. Neither service needs a credit card.

1. **Database:** create a free project at [neon.tech](https://neon.tech) and copy its connection string (`postgresql://…?sslmode=require`).
2. **Code:** push this folder to a GitHub repository.
3. **App:** on [render.com](https://render.com), choose **New → Blueprint** and select the repository. Render reads `render.yaml` and asks for `DATABASE_URL`; paste the Neon string. It generates `SESSION_SECRET` itself.
4. Wait for the deploy, then open `https://<service>.onrender.com`. The tables and demo accounts are created on first start.

Notes:
- Render's free instances sleep after about 15 minutes without traffic. The first request after that takes about 30–50 seconds; after that the app is fast.
- Without `DATABASE_URL`, the app still runs on SQLite, but on Render's free tier that file is wiped whenever the instance restarts. Use Postgres for the review link.
- Check `/api/health`: it returns `{"ok":true,"storage":"postgres"}` when the database is connected.

---

## Project structure

```
server/
  index.js      entry point: reads env, opens storage, seeds, starts HTTP
  app.js        Express routes: auth, documents, sharing, import (createApp() makes it testable)
  db.js         storage adapter: one async interface over SQLite and Postgres + schema
  auth.js       password hashing (scrypt) and signed session cookies (HMAC)
  content.js    HTML allow-list sanitiser and .txt / .md / .docx importers
  seed.js       demo accounts and sample documents
client/src/
  App.jsx               session check + two routes (/ and /d/:id)
  pages/LoginPage.jsx   sign-in with one-click demo accounts
  pages/HomePage.jsx    owned / shared lists, new document, file import
  pages/EditorPage.jsx  TipTap editor, autosave, conflict handling, polling
  components/           Toolbar, ShareDialog, toasts, shared UI
tests/api.test.js       API integration tests (run on SQLite and on a Postgres emulator)
docs/                   architecture note, AI workflow note, screenshots
```

## Tests

`npm test` runs 14 API integration tests (Vitest + Supertest), **twice**: once on SQLite and once on `pg-mem`, an in-memory Postgres emulator. This shows that the same SQL works on both engines. The tests cover:

- authentication (no session, wrong password, forged cookie)
- create → rename → edit → reopen, with formatting preserved exactly
- HTML sanitisation (scripts and event handlers are stripped)
- the 409 conflict flow when two people save from the same version
- sharing: viewer can read but not edit; editor can edit but not share or delete; revoking access works; non-shared users get 404
- importing .md, .docx and .txt files, and rejecting unsupported, empty, corrupted and oversized files

## Known limitations

These are deliberate cuts. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the reasoning.

- No real-time co-editing. Concurrent edits are detected and resolved, not merged.
- Accounts are seeded; there is no sign-up or password reset.
- Import only creates *new* documents. Images and tables from .docx files are not kept.
- No version history, comments or export.
- No rate limiting on login.
