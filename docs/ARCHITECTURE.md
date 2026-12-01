# Architecture note

## The product slice I chose

The brief asks for a Google Docs–like editor, but it is mainly testing judgment. I treated it as one question: **what would make a small team trust this tool with real documents?** My answer was three things, so I went deep on those and kept everything else simple:

1. **Writing feels solid.** A proper rich-text editor (not `contenteditable` + `execCommand`), autosave with an honest status line, keyboard shortcuts, and a warning before you lose unsaved work.
2. **Sharing has real rules.** Owner, editor and viewer roles are enforced **on the server**, not only hidden in the UI, and every rule has a test.
3. **Nobody silently loses work.** If two people save from the same version, the second save is rejected and that person chooses what to do. For a tool built around sharing, silent overwrites are the worst failure, so this got priority over features like comments or export.

## System overview

```
┌──────────────────────── Browser (React + Vite) ────────────────────────┐
│  LoginPage        one-click demo accounts                              │
│  HomePage         Owned by me / Shared with me · New doc · Import file │
│  EditorPage       TipTap editor · Toolbar · autosave · conflict banner │
│                   · 10 s polling for others' changes · ShareDialog     │
└───────────────────────────────┬────────────────────────────────────────┘
                                │ JSON over HTTPS, session cookie
┌───────────────────────────────▼──── Node + Express (one service) ──────┐
│  auth.js     scrypt passwords · HMAC-signed httpOnly session cookie    │
│  app.js      routes · role checks (owner / editor / viewer)            │
│              · optimistic concurrency (version check in UPDATE)        │
│  content.js  HTML allow-list sanitiser · .txt / .md / .docx importers  │
│  static      serves the built frontend from /dist                      │
└───────────────────────────────┬────────────────────────────────────────┘
                                │ db.js: one async interface, portable SQL
┌───────────────────────────────▼──────────────── Storage ───────────────┐
│  SQLite (local dev, tests)        Postgres (production, e.g. Neon)     │
│  users · documents (title, html content, version, updated_by)          │
│  document_shares (document_id, user_id, role)                          │
└────────────────────────────────────────────────────────────────────────┘
```

## Key decisions and trade-offs

**Editor: TipTap (ProseMirror).** The browser's built-in editing APIs produce inconsistent markup and are deprecated. TipTap gives a structured document model, reliable lists and headings, undo history, and clean HTML out. It costs bundle size (about 200 KB gzipped). For an editor product, I think that is the right place to spend it.

**Storage format: sanitised HTML, not ProseMirror JSON.** HTML can be read without tools, imports naturally (Markdown → HTML, .docx → HTML), and makes a later export feature trivial. The risk with HTML is stored XSS, so every write path (editor saves *and* imports) goes through one allow-list sanitiser (`content.js`). It keeps only the tags the editor can produce (`p, h1–h3, strong, em, u, s, ul, ol, li, blockquote, a, …`) and nothing else. A test checks that scripts and event handlers are stripped.

**Concurrency: optimistic locking, not real-time merging.** Every document has a `version`. A save is `UPDATE … SET version = version + 1 WHERE id = ? AND version = ?`, so it is atomic: if zero rows change, someone else saved first, and the API returns **409** with the latest version. The user then chooses *Load their version* or *Overwrite with mine*. On top of that, an idle editor polls every 10 s and loads newer versions, so conflicts only happen when two people really type at the same moment. Real-time co-editing (CRDT/OT over WebSockets) is the "correct" answer, but it is several days of work to do well. A half-built version is worse than an honest lock.

**Access control lives in one function.** `loadDocument(id, user)` returns the caller's role or throws. Every document route starts there, and permission checks are one line each (`viewer` → 403 on save; non-owner → 403 on share or delete). A user with no access gets **404**, the same as for a missing document, so document IDs can't be used to find out which documents exist.

**Auth: seeded accounts, real mechanics.** The brief allows mocked auth. I kept the user list seeded, but the mechanics are real: scrypt password hashes, an HMAC-signed `httpOnly`, `SameSite=Lax` (and `Secure` in production) cookie, constant-time comparisons. Sign-up would add screens without showing anything new about sharing, so I cut it.

**File upload as import.** "Upload a file and keep working on it as a document" is the most product-relevant option. .txt, .md and .docx cover plain notes, developer docs and Word files. The importer checks the extension, size (5 MB), emptiness, binary content in text files, and the .docx zip signature. Each failure returns a clear message. Losing content (images, tables) is reported to the user, not hidden.

**One deployable unit, two storage engines.** The Express app serves the built frontend, so there is one free web service, one URL, and no CORS. `db.js` gives SQLite (zero setup for reviewers running locally) and Postgres (survives restarts on free hosting) the same interface. All SQL uses portable types, and the test suite runs on **both** engines (Postgres through `pg-mem`) to keep that true.

**Testing where bugs would hurt most.** The tests are API integration tests, not UI unit tests. Permission leaks, lost writes and unsafe imports are the expensive bugs, and they all sit behind the API. I checked the UI by running through the main flows in a headless browser (screenshots in `docs/screenshots/`).

## What I intentionally deprioritised

| Cut | Why |
|---|---|
| Real-time co-editing and cursors | Large to build well. Conflict detection + polling covers the risk (lost work) at a fraction of the cost. |
| Sign-up, password reset, OAuth | Seeded users are enough to show sharing. |
| Version history, comments, export | Stretch items. I put the time into the conflict flow instead. |
| Images, tables, fonts, colours | Each one adds editor, sanitiser and import work, but none is core to "write and share a document". |
| Importing into an *existing* document | "New document from file" is simpler to understand and covers the main need. |
| Login rate limiting, audit log, CSRF tokens | `SameSite=Lax` cookies + JSON APIs are a reasonable baseline for a demo. A production build would add these first. |

## What I would build next (2–4 hours)

1. **Version history** (about 1.5 h): write the previous content into a `document_versions` table on each save (throttled), then add a side panel to view and restore. This reuses the existing version number.
2. **Export to Markdown / PDF** (about 45 min): HTML → Markdown with `turndown`, PDF through the browser's print stylesheet.
3. **Presence indicator** (about 1 h): extend the existing poll to report "Bob is viewing", as a first step toward real-time collaboration.
4. **Hardening** (about 45 min): login rate limiting, a CSRF header check, and a Playwright end-to-end test of the share flow in CI.
