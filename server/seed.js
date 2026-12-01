// Demo accounts and sample documents, created once on an empty database.

import crypto from 'node:crypto';
import { hashPassword } from './auth.js';

export const DEMO_USERS = [
  { name: 'Alice Owner', email: 'alice@example.com' },
  { name: 'Bob Editor', email: 'bob@example.com' },
  { name: 'Carol Viewer', email: 'carol@example.com' },
];

const WELCOME = `
<h1>Welcome to Folio</h1>
<p>This document is <strong>owned by Alice</strong> and shared with <strong>Bob</strong> (can edit)
and <strong>Carol</strong> (view only). Sign in as each of them to see how access changes.</p>
<h2>Try the editor</h2>
<ul>
  <li><strong>Bold</strong>, <em>italic</em> and <u>underline</u> (Ctrl/⌘ + B, I, U)</li>
  <li>Headings from the <em>Style</em> menu</li>
  <li>Bulleted and numbered lists</li>
</ul>
<ol>
  <li>Changes save automatically a moment after you stop typing.</li>
  <li>If two people edit at once, Folio warns the second person instead of overwriting.</li>
</ol>
<blockquote>Tip: use "Import file" on the home page to turn a .txt, .md or .docx file into a document.</blockquote>
`.trim();

const NOTES = `
<h2>Weekly sync – notes</h2>
<p>Owned by Bob and shared with Alice as a <em>viewer</em>, so Alice can read but not edit.</p>
<ul><li>Ship the editor MVP</li><li>Review sharing permissions</li></ul>
`.trim();

export async function seedIfEmpty(db, { password = 'demo1234' } = {}) {
  const existing = await db.get('SELECT COUNT(*) AS n FROM users');
  if (Number(existing.n) > 0) return false;

  const ts = new Date().toISOString();
  const ids = {};
  for (const u of DEMO_USERS) {
    const id = crypto.randomUUID();
    ids[u.email] = id;
    await db.run(
      'INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, u.email, u.name, hashPassword(password), ts],
    );
  }
  const alice = ids['alice@example.com'];
  const bob = ids['bob@example.com'];
  const carol = ids['carol@example.com'];

  const addDoc = async (owner, title, content) => {
    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO documents (id, owner_id, title, content, version, created_at, updated_at, updated_by)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
      [id, owner, title, content, ts, ts, owner],
    );
    return id;
  };
  const share = (docId, userId, role) => db.run(
    'INSERT INTO document_shares (document_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
    [docId, userId, role, ts],
  );

  const welcome = await addDoc(alice, 'Welcome to Folio', WELCOME);
  await share(welcome, bob, 'editor');
  await share(welcome, carol, 'viewer');
  const notes = await addDoc(bob, 'Weekly sync – notes', NOTES);
  await share(notes, alice, 'viewer');
  return true;
}
