// HTTP API. `createApp` takes its dependencies (db, secret) as arguments so the
// tests can build an isolated app on an in-memory database.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  SESSION_COOKIE, createSessionToken, parseCookies, readSessionToken,
  sessionCookieOptions, verifyPassword,
} from './auth.js';
import {
  MAX_CONTENT_BYTES, MAX_UPLOAD_BYTES, importFile, sanitizeDocumentHtml,
} from './content.js';

const ROLES = ['viewer', 'editor'];
const MAX_TITLE = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const now = () => new Date().toISOString();

function normaliseTitle(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new HttpError(400, 'Title must be text.');
  const title = raw.replace(/\s+/g, ' ').trim();
  if (!title) throw new HttpError(400, 'Title cannot be empty.');
  if (title.length > MAX_TITLE) throw new HttpError(400, `Title must be ${MAX_TITLE} characters or fewer.`);
  return title;
}

function normaliseContent(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new HttpError(400, 'Content must be an HTML string.');
  const clean = sanitizeDocumentHtml(raw);
  if (Buffer.byteLength(clean) > MAX_CONTENT_BYTES) {
    throw new HttpError(413, 'This document is too large to save (limit is 1 MB).');
  }
  return clean;
}

export function createApp({ db, secret, secureCookies = false, staticDir } = {}) {
  if (!db) throw new Error('createApp needs a db');
  if (!secret) throw new Error('createApp needs a session secret');

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  // ---------- helpers ----------

  async function requireUser(req, _res, next) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    const userId = readSessionToken(token, secret);
    const user = userId && await db.get('SELECT id, email, name FROM users WHERE id = ?', [userId]);
    if (!user) return next(new HttpError(401, 'Please sign in.'));
    req.user = user;
    next();
  }

  /** Returns { doc, role } where role is 'owner' | 'editor' | 'viewer'. 404s if no access. */
  async function loadDocument(docId, user) {
    const doc = await db.get(
      `SELECT d.*, o.name AS owner_name, o.email AS owner_email, ub.name AS updated_by_name
         FROM documents d
         JOIN users o ON o.id = d.owner_id
         LEFT JOIN users ub ON ub.id = d.updated_by
        WHERE d.id = ?`,
      [docId],
    );
    // Same 404 for "doesn't exist" and "not shared with you": we don't leak which documents exist.
    if (!doc) throw new HttpError(404, 'Document not found.');
    if (doc.owner_id === user.id) return { doc, role: 'owner' };
    const share = await db.get(
      'SELECT role FROM document_shares WHERE document_id = ? AND user_id = ?', [docId, user.id],
    );
    if (!share) throw new HttpError(404, 'Document not found.');
    return { doc, role: share.role };
  }

  async function listCollaborators(docId) {
    const rows = await db.all(
      `SELECT u.id, u.name, u.email, s.role
         FROM document_shares s JOIN users u ON u.id = s.user_id
        WHERE s.document_id = ?
        ORDER BY u.name`,
      [docId],
    );
    return rows;
  }

  async function serializeDocument(doc, role) {
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      version: Number(doc.version),
      role,
      owner: { id: doc.owner_id, name: doc.owner_name, email: doc.owner_email },
      collaborators: await listCollaborators(doc.id),
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
      updatedBy: doc.updated_by_name ?? null,
    };
  }

  async function createDocument(ownerId, title, content) {
    const id = crypto.randomUUID();
    const ts = now();
    await db.run(
      `INSERT INTO documents (id, owner_id, title, content, version, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
      [id, ownerId, title, content, ts, ts, ownerId],
    );
    return id;
  }

  // ---------- auth ----------

  app.get('/api/health', (_req, res) => res.json({ ok: true, storage: db.kind }));

  app.post('/api/auth/login', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) throw new HttpError(400, 'Enter your email and password.');
    const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'Incorrect email or password.');
    }
    res.cookie(SESSION_COOKIE, createSessionToken(user.id, secret), sessionCookieOptions(secureCookies));
    res.json({ user: { id: user.id, email: user.email, name: user.name } });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // Returns { user: null } rather than 401 so the app can check the session quietly on load.
  app.get('/api/auth/me', async (req, res) => {
    const userId = readSessionToken(parseCookies(req.headers.cookie)[SESSION_COOKIE], secret);
    const user = userId ? await db.get('SELECT id, email, name FROM users WHERE id = ?', [userId]) : null;
    res.json({ user: user ?? null });
  });

  // People you can share with (seeded demo accounts).
  app.get('/api/users', requireUser, async (req, res) => {
    const users = await db.all('SELECT id, name, email FROM users WHERE id <> ? ORDER BY name', [req.user.id]);
    res.json({ users });
  });

  // ---------- documents ----------

  app.get('/api/documents', requireUser, async (req, res) => {
    const owned = await db.all(
      `SELECT d.id, d.title, d.updated_at, COUNT(s.user_id) AS share_count
         FROM documents d
         LEFT JOIN document_shares s ON s.document_id = d.id
        WHERE d.owner_id = ?
        GROUP BY d.id, d.title, d.updated_at
        ORDER BY d.updated_at DESC`,
      [req.user.id],
    );
    const shared = await db.all(
      `SELECT d.id, d.title, d.updated_at, s.role, o.name AS owner_name
         FROM document_shares s
         JOIN documents d ON d.id = s.document_id
         JOIN users o ON o.id = d.owner_id
        WHERE s.user_id = ?
        ORDER BY d.updated_at DESC`,
      [req.user.id],
    );
    res.json({
      owned: owned.map((d) => ({
        id: d.id, title: d.title, updatedAt: d.updated_at, role: 'owner', shareCount: Number(d.share_count),
      })),
      shared: shared.map((d) => ({
        id: d.id, title: d.title, updatedAt: d.updated_at, role: d.role, ownerName: d.owner_name,
      })),
    });
  });

  app.post('/api/documents', requireUser, async (req, res) => {
    const title = normaliseTitle(req.body?.title ?? 'Untitled document');
    const content = normaliseContent(req.body?.content ?? '<p></p>');
    const id = await createDocument(req.user.id, title, content);
    const { doc, role } = await loadDocument(id, req.user);
    res.status(201).json({ document: await serializeDocument(doc, role) });
  });

  app.get('/api/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDocument(req.params.id, req.user);
    res.json({ document: await serializeDocument(doc, role) });
  });

  // Save title and/or content. Optimistic concurrency: the client sends the
  // version it last loaded; if someone else saved in between we return 409
  // instead of silently overwriting their work.
  app.patch('/api/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDocument(req.params.id, req.user);
    if (role === 'viewer') throw new HttpError(403, 'You have view-only access to this document.');

    const baseVersion = req.body?.baseVersion;
    if (!Number.isInteger(baseVersion)) throw new HttpError(400, 'baseVersion is required.');
    const title = normaliseTitle(req.body?.title);
    const content = normaliseContent(req.body?.content);
    if (title === undefined && content === undefined) throw new HttpError(400, 'Nothing to save.');

    const result = await db.run(
      `UPDATE documents
          SET title = ?, content = ?, version = version + 1, updated_at = ?, updated_by = ?
        WHERE id = ? AND version = ?`,
      [title ?? doc.title, content ?? doc.content, now(), req.user.id, doc.id, baseVersion],
    );
    const fresh = await loadDocument(doc.id, req.user);
    if (result.changes === 0) {
      throw new HttpError(409, 'This document was changed by someone else since you opened it.', {
        document: await serializeDocument(fresh.doc, fresh.role),
      });
    }
    res.json({ document: await serializeDocument(fresh.doc, fresh.role) });
  });

  app.delete('/api/documents/:id', requireUser, async (req, res) => {
    const { doc, role } = await loadDocument(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can delete this document.');
    await db.run('DELETE FROM document_shares WHERE document_id = ?', [doc.id]);
    await db.run('DELETE FROM documents WHERE id = ?', [doc.id]);
    res.status(204).end();
  });

  // ---------- file import ----------

  app.post('/api/documents/import', requireUser, (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'File is too large (limit is 5 MB).'));
      return next(new HttpError(400, 'Upload failed. Please choose a single file.'));
    });
  }, async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file to import.');
    const { title, html, warnings } = await importFile(req.file);
    const id = await createDocument(req.user.id, title, html);
    const { doc, role } = await loadDocument(id, req.user);
    res.status(201).json({ document: await serializeDocument(doc, role), warnings });
  });

  // ---------- sharing ----------

  app.post('/api/documents/:id/shares', requireUser, async (req, res) => {
    const { doc, role } = await loadDocument(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can share this document.');

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const shareRole = req.body?.role ?? 'editor';
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    if (!ROLES.includes(shareRole)) throw new HttpError(400, 'Role must be "viewer" or "editor".');

    const target = await db.get('SELECT id, name, email FROM users WHERE email = ?', [email]);
    if (!target) throw new HttpError(404, `No Folio account uses ${email}.`);
    if (target.id === doc.owner_id) throw new HttpError(400, 'You already own this document.');

    await db.run(
      `INSERT INTO document_shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (document_id, user_id) DO UPDATE SET role = excluded.role`,
      [doc.id, target.id, shareRole, now()],
    );
    res.status(201).json({ collaborators: await listCollaborators(doc.id) });
  });

  app.delete('/api/documents/:id/shares/:userId', requireUser, async (req, res) => {
    const { doc, role } = await loadDocument(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can change sharing.');
    await db.run('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?', [doc.id, req.params.userId]);
    res.json({ collaborators: await listCollaborators(doc.id) });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  // ---------- frontend ----------

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    const indexHtml = path.join(staticDir, 'index.html');
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(indexHtml) : next()));
  }

  // ---------- errors ----------

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.too.large') err = new HttpError(413, 'Request is too large.');
    if (err.type === 'entity.parse.failed') err = new HttpError(400, 'Request body is not valid JSON.');
    const status = err.status && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message,
      ...(err.extra ?? {}),
    });
  });

  return app;
}
