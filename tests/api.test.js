// API integration tests. Each suite runs twice: once on SQLite (local/dev) and
// once on an in-memory Postgres emulator (pg-mem), so we know the same SQL
// works on both storage engines we support.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { newDb } from 'pg-mem';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { seedIfEmpty } from '../server/seed.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const PASSWORD = 'demo1234';

const engines = {
  sqlite: () => openDb({ sqliteFile: ':memory:' }),
  postgres: () => {
    const { Pool } = newDb().adapters.createPg();
    return openDb({ pgPool: new Pool() });
  },
};

describe.each(Object.keys(engines))('Folio API on %s', (engine) => {
  let app;

  beforeEach(async () => {
    const db = await engines[engine]();
    await seedIfEmpty(db, { password: PASSWORD });
    app = createApp({ db, secret: 'test-secret' });
  });

  async function signIn(name) {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email: `${name}@example.com`, password: PASSWORD });
    expect(res.status).toBe(200);
    return agent;
  }

  async function createDoc(agent, title = 'Plan') {
    const res = await agent.post('/api/documents').send({ title });
    expect(res.status).toBe(201);
    return res.body.document;
  }

  describe('authentication', () => {
    it('rejects requests without a session', async () => {
      const res = await request(app).get('/api/documents');
      expect(res.status).toBe(401);
    });

    it('rejects a wrong password with a generic message', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: 'alice@example.com', password: 'nope' });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Incorrect email or password.');
    });

    it('rejects a tampered session cookie', async () => {
      const res = await request(app).get('/api/documents').set('Cookie', 'folio_session=abc.123.forged');
      expect(res.status).toBe(401);
    });
  });

  describe('documents', () => {
    it('creates, renames, edits and reopens a document with its formatting intact', async () => {
      const alice = await signIn('alice');
      const doc = await createDoc(alice, 'Draft');
      expect(doc).toMatchObject({ title: 'Draft', role: 'owner', version: 1 });

      const html = '<h1>Title</h1><p><strong>bold</strong> <em>italic</em> <u>under</u></p>'
        + '<ul><li><p>one</p></li></ul><ol><li><p>two</p></li></ol>';
      const saved = await alice.patch(`/api/documents/${doc.id}`)
        .send({ title: '  Final   plan ', content: html, baseVersion: 1 });
      expect(saved.status).toBe(200);
      expect(saved.body.document.version).toBe(2);

      const reopened = await alice.get(`/api/documents/${doc.id}`);
      expect(reopened.body.document.title).toBe('Final plan'); // whitespace normalised
      expect(reopened.body.document.content).toBe(html);
    });

    it('strips scripts and unsupported markup before storing content', async () => {
      const alice = await signIn('alice');
      const doc = await createDoc(alice);
      await alice.patch(`/api/documents/${doc.id}`).send({
        content: '<p onclick="steal()">hi<script>alert(1)</script><img src=x onerror=alert(1)></p>',
        baseVersion: 1,
      });
      const { body } = await alice.get(`/api/documents/${doc.id}`);
      expect(body.document.content).toBe('<p>hi</p>');
    });

    it('validates titles', async () => {
      const alice = await signIn('alice');
      const doc = await createDoc(alice);
      const empty = await alice.patch(`/api/documents/${doc.id}`).send({ title: '   ', baseVersion: 1 });
      expect(empty.status).toBe(400);
      const long = await alice.patch(`/api/documents/${doc.id}`).send({ title: 'x'.repeat(201), baseVersion: 1 });
      expect(long.status).toBe(400);
    });

    it('refuses to overwrite a newer version (409) instead of losing someone else\'s work', async () => {
      const alice = await signIn('alice');
      const bob = await signIn('bob');
      const doc = await createDoc(alice);
      await alice.post(`/api/documents/${doc.id}/shares`).send({ email: 'bob@example.com', role: 'editor' });

      // Both opened version 1. Alice saves first.
      const first = await alice.patch(`/api/documents/${doc.id}`).send({ content: '<p>Alice</p>', baseVersion: 1 });
      expect(first.status).toBe(200);

      // Bob's save is based on the stale version and must be rejected.
      const stale = await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>Bob</p>', baseVersion: 1 });
      expect(stale.status).toBe(409);
      expect(stale.body.document).toMatchObject({ version: 2, content: '<p>Alice</p>', updatedBy: 'Alice Owner' });

      // After loading the latest version Bob can save on top of it.
      const retry = await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>Alice + Bob</p>', baseVersion: 2 });
      expect(retry.status).toBe(200);
      expect(retry.body.document.version).toBe(3);
    });
  });

  describe('sharing and access control', () => {
    it('lets an owner grant, change and revoke access', async () => {
      const alice = await signIn('alice');
      const bob = await signIn('bob');
      const doc = await createDoc(alice, 'Secret plan');

      // Not shared yet: Bob gets the same 404 as for a missing document.
      expect((await bob.get(`/api/documents/${doc.id}`)).status).toBe(404);

      // Viewer: can read, cannot edit, sees it under "shared with me".
      const shared = await alice.post(`/api/documents/${doc.id}/shares`).send({ email: 'BOB@example.com', role: 'viewer' });
      expect(shared.status).toBe(201);
      expect(shared.body.collaborators).toEqual([expect.objectContaining({ email: 'bob@example.com', role: 'viewer' })]);

      const asViewer = await bob.get(`/api/documents/${doc.id}`);
      expect(asViewer.status).toBe(200);
      expect(asViewer.body.document.role).toBe('viewer');
      const bobList = await bob.get('/api/documents');
      expect(bobList.body.shared.map((d) => d.title)).toContain('Secret plan');
      expect(bobList.body.owned.map((d) => d.title)).not.toContain('Secret plan');
      expect((await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>x</p>', baseVersion: 1 })).status).toBe(403);

      // Editor: can now save, but still cannot share or delete.
      await alice.post(`/api/documents/${doc.id}/shares`).send({ email: 'bob@example.com', role: 'editor' });
      expect((await bob.patch(`/api/documents/${doc.id}`).send({ content: '<p>x</p>', baseVersion: 1 })).status).toBe(200);
      expect((await bob.post(`/api/documents/${doc.id}/shares`).send({ email: 'carol@example.com' })).status).toBe(403);
      expect((await bob.delete(`/api/documents/${doc.id}`)).status).toBe(403);

      // Owner list shows the share count.
      const aliceList = await alice.get('/api/documents');
      expect(aliceList.body.owned.find((d) => d.id === doc.id).shareCount).toBe(1);

      // Revoke: Bob loses access entirely.
      const bobId = asViewer.body.document.collaborators[0].id;
      await alice.delete(`/api/documents/${doc.id}/shares/${bobId}`);
      expect((await bob.get(`/api/documents/${doc.id}`)).status).toBe(404);
    });

    it('validates share requests', async () => {
      const alice = await signIn('alice');
      const doc = await createDoc(alice);
      const share = (body) => alice.post(`/api/documents/${doc.id}/shares`).send(body);
      expect((await share({ email: 'not-an-email' })).status).toBe(400);
      expect((await share({ email: 'bob@example.com', role: 'admin' })).status).toBe(400);
      expect((await share({ email: 'nobody@example.com' })).status).toBe(404);
      expect((await share({ email: 'alice@example.com' })).status).toBe(400);
    });

    it('only the owner can delete, and deleting removes access for everyone', async () => {
      const alice = await signIn('alice');
      const bob = await signIn('bob');
      const doc = await createDoc(alice);
      await alice.post(`/api/documents/${doc.id}/shares`).send({ email: 'bob@example.com', role: 'editor' });
      expect((await alice.delete(`/api/documents/${doc.id}`)).status).toBe(204);
      expect((await bob.get(`/api/documents/${doc.id}`)).status).toBe(404);
      expect((await bob.get('/api/documents')).body.shared.find((d) => d.id === doc.id)).toBeUndefined();
    });
  });

  describe('file import', () => {
    it('turns a Markdown file into an editable, sanitised document', async () => {
      const alice = await signIn('alice');
      const res = await alice.post('/api/documents/import').attach('file', path.join(fixtures, 'notes.md'));
      expect(res.status).toBe(201);
      const { document } = res.body;
      expect(document.title).toBe('notes');
      expect(document.role).toBe('owner');
      expect(document.content).toContain('<h1>Meeting notes</h1>');
      expect(document.content).toContain('<strong>launch</strong>');
      expect(document.content).toContain('<li>Ship editor</li>');
      expect(document.content).not.toContain('script');
    });

    it('turns a .docx file into a document, keeping headings, emphasis and lists', async () => {
      const alice = await signIn('alice');
      const res = await alice.post('/api/documents/import').attach('file', path.join(fixtures, 'sample.docx'));
      expect(res.status).toBe(201);
      const { content, title } = res.body.document;
      expect(title).toBe('sample');
      expect(content).toContain('<h1>Quarterly report</h1>');
      expect(content).toContain('<strong>12%</strong>');
      expect(content).toContain('<em>mostly</em>');
      expect(content).toMatch(/<ul><li>Launched the editor<\/li>/);
      expect(content).not.toContain('<table');
      expect(res.body.warnings).toContain('Tables were converted to plain paragraphs.');
    });

    it('escapes HTML in plain-text files and keeps paragraphs', async () => {
      const alice = await signIn('alice');
      const res = await alice.post('/api/documents/import')
        .attach('file', Buffer.from('Hello <b>world</b>\n\nSecond paragraph\nsame paragraph'), 'hello.txt');
      expect(res.status).toBe(201);
      expect(res.body.document.content)
        .toBe('<p>Hello &lt;b&gt;world&lt;/b&gt;</p><p>Second paragraph<br />same paragraph</p>');
    });

    it('rejects unsupported, empty, corrupted and oversized files with clear messages', async () => {
      const alice = await signIn('alice');
      const upload = (buffer, name) => alice.post('/api/documents/import').attach('file', buffer, name);

      const pdf = await upload(Buffer.from('%PDF-1.4'), 'report.pdf');
      expect(pdf.status).toBe(422);
      expect(pdf.body.error).toMatch(/Supported: \.txt, \.md, \.docx/);

      expect((await upload(Buffer.alloc(0), 'empty.txt')).status).toBe(422);
      expect((await upload(Buffer.from('not a zip'), 'fake.docx')).status).toBe(422);
      expect((await upload(Buffer.from([0x00, 0x01, 0x02]), 'binary.txt')).status).toBe(422);
      expect((await upload(Buffer.alloc(6 * 1024 * 1024, 'a'), 'huge.txt')).status).toBe(413);

      const none = await alice.post('/api/documents/import');
      expect(none.status).toBe(400);
    });
  });
});
