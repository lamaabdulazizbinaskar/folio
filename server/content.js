// Everything about document content: the HTML allow-list and file importers.
//
// Documents are stored as HTML restricted to exactly what the editor can
// produce. Every write path (editor saves AND file imports) goes through
// `sanitizeDocumentHtml`, so stored content can never carry scripts, styles
// or markup the editor does not understand.

import path from 'node:path';
import sanitizeHtml from 'sanitize-html';
import { marked } from 'marked';
import mammoth from 'mammoth';

export const MAX_CONTENT_BYTES = 1_000_000; // 1 MB of HTML per document
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB per uploaded file
export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'];

const ALLOWED = {
  allowedTags: ['p', 'br', 'h1', 'h2', 'h3', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li',
    'blockquote', 'code', 'pre', 'hr', 'a'],
  allowedAttributes: { a: ['href'], ol: ['start'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    b: 'strong',
    i: 'em',
    strike: 's',
    del: 's',
    h4: 'h3',
    h5: 'h3',
    h6: 'h3',
  },
  // Tags not listed above (e.g. table, td, div, span) are removed but their text is kept,
  // so a .docx table turns into the paragraphs inside its cells.
  // Drop the *contents* of these entirely (default would keep their text).
  nonTextTags: ['style', 'script', 'textarea', 'option', 'noscript', 'title', 'head'],
};

export function sanitizeDocumentHtml(html) {
  const clean = sanitizeHtml(String(html ?? ''), ALLOWED).trim();
  return clean === '' ? '<p></p>' : clean;
}

export class ImportError extends Error {
  constructor(message) {
    super(message);
    this.status = 422;
  }
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function decodeUtf8Text(buffer) {
  if (buffer.includes(0)) throw new ImportError('This file does not look like plain text.');
  return buffer.toString('utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

export function textToHtml(text) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length === 0) return '<p></p>';
  return paragraphs.map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
}

/** Turn an uploaded file into { title, html, warnings }. Throws ImportError for bad input. */
export async function importFile({ originalname, buffer }) {
  const ext = path.extname(originalname || '').toLowerCase();
  const title = path.basename(originalname || 'Imported document', ext).trim().slice(0, 200)
    || 'Imported document';
  const warnings = [];

  if (!SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new ImportError(`Unsupported file type "${ext || 'unknown'}". Supported: .txt, .md, .docx`);
  }
  if (!buffer || buffer.length === 0) throw new ImportError('The file is empty.');

  let html;
  if (ext === '.txt') {
    html = textToHtml(decodeUtf8Text(buffer));
  } else if (ext === '.md' || ext === '.markdown') {
    html = marked.parse(decodeUtf8Text(buffer), { async: false, gfm: true });
  } else {
    // .docx files are zip archives and must start with "PK".
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new ImportError('This .docx file appears to be corrupted (or is an old .doc file).');
    }
    try {
      const result = await mammoth.convertToHtml({ buffer });
      html = result.value;
    } catch {
      throw new ImportError('Could not read this .docx file.');
    }
    if (/<img\b/i.test(html)) warnings.push('Images are not supported yet and were removed.');
    if (/<table\b/i.test(html)) warnings.push('Tables were converted to plain paragraphs.');
  }

  const clean = sanitizeDocumentHtml(html);
  if (Buffer.byteLength(clean) > MAX_CONTENT_BYTES) {
    throw new ImportError('This file is too long to import (over 1 MB of text).');
  }
  return { title, html: clean, warnings };
}
