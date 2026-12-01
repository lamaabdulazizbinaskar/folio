import { useCallback, useEffect, useRef, useState } from 'react';
import { api, MAX_UPLOAD_MB, SUPPORTED_UPLOADS } from '../api.js';
import { Logo, RoleBadge, UserMenu, timeAgo } from '../components/common.jsx';

export default function HomePage({ user, navigate, notify, onSignOut }) {
  const [docs, setDocs] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const fileInput = useRef(null);

  const load = useCallback(async () => {
    try {
      setLoadError('');
      setDocs(await api.listDocuments());
    } catch (err) {
      if (err.status === 401) return onSignOut();
      setLoadError(err.message);
    }
  }, [onSignOut]);

  useEffect(() => { load(); }, [load]);

  const createDoc = async () => {
    setBusy(true);
    try {
      const { document } = await api.createDocument('Untitled document');
      navigate(`/d/${document.id}`);
    } catch (err) {
      notify(err.message, 'error');
      setBusy(false);
    }
  };

  const importFile = async (file) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      notify(`"${file.name}" is larger than ${MAX_UPLOAD_MB} MB.`, 'error');
      return;
    }
    setBusy(true);
    try {
      const { document, warnings } = await api.importFile(file);
      notify(`Imported "${file.name}"`, 'success');
      warnings?.forEach((w) => notify(w, 'info'));
      navigate(`/d/${document.id}`);
    } catch (err) {
      notify(err.message, 'error');
      setBusy(false);
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const deleteDoc = async (doc) => {
    try {
      await api.deleteDocument(doc.id);
      setConfirmDelete(null);
      notify(`Deleted "${doc.title}"`, 'success');
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length > 1) notify('Drop one file at a time.', 'info');
    importFile(e.dataTransfer.files[0]);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Logo onClick={() => navigate('/')} />
        <UserMenu user={user} onSignOut={onSignOut} />
      </header>

      <main className="home">
        <section className="home-actions">
          <button type="button" className="new-doc-card" onClick={createDoc} disabled={busy}>
            <span className="new-doc-plus" aria-hidden="true">+</span>
            <span>
              <strong>New document</strong>
              <span className="muted">Start from a blank page</span>
            </span>
          </button>

          <div
            className={`dropzone ${dragging ? 'is-dragging' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <strong>Import a file as a new document</strong>
            <span className="muted">
              Drop it here or{' '}
              <button type="button" className="link-btn" onClick={() => fileInput.current?.click()} disabled={busy}>
                browse
              </button>
            </span>
            <span className="hint">Supported: .txt, .md, .docx · up to {MAX_UPLOAD_MB} MB · images in .docx are not imported</span>
            <input
              ref={fileInput}
              type="file"
              accept={SUPPORTED_UPLOADS}
              hidden
              onChange={(e) => importFile(e.target.files[0])}
            />
          </div>
        </section>

        {loadError && (
          <div className="banner banner-error">
            {loadError} <button type="button" className="btn btn-sm" onClick={load}>Retry</button>
          </div>
        )}

        {!docs && !loadError && <div className="spinner" aria-label="Loading documents" />}

        {docs && (
          <>
            <DocSection
              title="Owned by me"
              empty="You don't own any documents yet. Create one or import a file."
              docs={docs.owned}
              navigate={navigate}
              renderMeta={(d) => (d.shareCount > 0
                ? <span className="badge badge-shared">Shared with {d.shareCount}</span>
                : <span className="badge">Private</span>)}
              renderActions={(d) => (confirmDelete === d.id ? (
                <span className="confirm-inline">
                  Delete for everyone?
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => deleteDoc(d)}>Delete</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(null)}>Cancel</button>
                </span>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(d.id)} aria-label={`Delete ${d.title}`}>
                  Delete
                </button>
              ))}
            />
            <DocSection
              title="Shared with me"
              empty="Nothing has been shared with you yet."
              docs={docs.shared}
              navigate={navigate}
              renderMeta={(d) => (
                <>
                  <span className="muted">Owner: {d.ownerName}</span>
                  <RoleBadge role={d.role} />
                </>
              )}
            />
          </>
        )}
      </main>
    </div>
  );
}

function DocSection({ title, empty, docs, navigate, renderMeta, renderActions }) {
  return (
    <section className="doc-section">
      <h2>{title} <span className="count">{docs.length}</span></h2>
      {docs.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <ul className="doc-list">
          {docs.map((d) => (
            <li key={d.id} className="doc-row">
              <a
                href={`/d/${d.id}`}
                className="doc-link"
                onClick={(e) => { e.preventDefault(); navigate(`/d/${d.id}`); }}
              >
                <DocIcon />
                <span className="doc-title">{d.title}</span>
              </a>
              <span className="doc-meta">{renderMeta(d)}</span>
              <span className="doc-time muted">{timeAgo(d.updatedAt)}</span>
              <span className="doc-actions">{renderActions?.(d)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DocIcon() {
  return (
    <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden="true" className="doc-icon">
      <path d="M2 0h10l6 6v14a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="var(--accent)" />
      <path d="M12 0v4a2 2 0 0 0 2 2h4z" fill="#a5b4fc" />
      <rect x="4" y="10" width="10" height="1.6" rx=".8" fill="#fff" />
      <rect x="4" y="13.5" width="10" height="1.6" rx=".8" fill="#fff" />
      <rect x="4" y="17" width="6" height="1.6" rx=".8" fill="#fff" />
    </svg>
  );
}
