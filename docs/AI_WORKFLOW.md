# AI workflow note

<!-- TODO before submitting: read this through and edit it so it matches exactly what YOU did. Delete this comment. -->

## 1. Which AI tools I used

- **Claude (Anthropic)** as the main coding assistant: breaking down the brief, drafting code, tests and docs, and running checks (test runs and a scripted headless-Chrome walkthrough).
- No other AI code generators.

## 2. Where AI materially sped up my work

- **Turning the brief into a checklist.** Features, deliverables and evaluation criteria in minutes, so I could spend my time on scope decisions (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- **Boilerplate.** Express routes, the storage adapter, CSS and the share dialog. This is code I could write myself, but slowly.
- **Test breadth.** It quickly proposed edge cases I would probably have skipped in a timebox: a binary file renamed to `.txt`, a fake `.docx`, a 6 MB upload, a forged session cookie, sharing with yourself.
- **Running the same tests on two databases.** Running the suite on SQLite *and* a Postgres emulator (`pg-mem`) took one small change, and it caught a real bug (below).
- **Docs.** First drafts of the README, this note and the architecture note, which I then edited.

## 3. AI-generated output I changed or rejected

| What the AI produced | What was wrong | What I did |
|---|---|---|
| A correlated subquery to count shares per document | Worked on SQLite, **failed on Postgres** (production) | Rewrote it as `LEFT JOIN … GROUP BY`; caught by running the tests on both engines |
| A sign-out callback re-created on every render | The editor's load effect depended on it, so any toast would **reload the document and throw away unsaved typing** | Made the callback stable (`useCallback`) |
| Adding TipTap's Underline extension separately | TipTap v3's StarterKit already includes it, so it would have registered twice | Removed the extra extension |
| Turning .docx table cells into paragraphs | Produced nested paragraphs, with big empty gaps | Rejected; now only the table tags are dropped and the cell text is kept |
| A `401` response for "not signed in yet" on page load | Showed a red console error on every visit | Changed the endpoint to return `{ user: null }` |
| Editor header and status line | The current user's avatar appeared twice; viewers saw a green "saved" tick on a read-only document | Fixed both after reviewing screenshots |
| Proposal to build real-time co-editing | Too big to do well in the timebox | Rejected; chose optimistic locking (409 + user choice) plus polling |

<!-- TODO: add anything you changed or decided yourself while reviewing the code -->

## 4. How I verified correctness, UX quality and reliability

- **Correctness:** 14 API integration tests (Vitest + Supertest), run on **both** SQLite and Postgres (28 runs). They cover auth, formatting surviving a save/reopen, HTML sanitisation, every sharing rule (viewer/editor/owner/no access), the 409 conflict flow, and the import of good and bad files.
- **UX quality:** a scripted headless-Chrome walkthrough of the real app, with screenshots reviewed after each change (`docs/screenshots/`). It covers sign-in, formatting, reload, sharing, Bob and Alice editing at the same time, Carol's read-only view, importing .md/.docx, rejecting a .pptx, and a 390 px mobile layout.
- **Reliability:** in the walkthrough I **stopped the server mid-edit**. The editor showed "Can't reach the server — retrying…", then saved automatically when the server came back, and the edit was still there after a reload. I also checked a clean install from the zipped source (`npm ci && npm test && npm run build`) and production mode (`NODE_ENV=production`, secure cookies).
- **Code review:** I read every module myself, focusing on the parts where AI code tends to look right but isn't: SQL portability, React effect dependencies, and autosave timing.

**My rule of thumb:** AI writes the first draft. Tests, a real browser and my own review decide whether it ships.
