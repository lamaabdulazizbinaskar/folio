import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { api } from '../api.js';
import Toolbar from '../components/Toolbar.jsx';
import ShareDialog from '../components/ShareDialog.jsx';
import { Avatar, Logo, RoleBadge, timeAgo } from '../components/common.jsx';

const SAVE_DELAY_MS = 800; // autosave this long after the last keystroke
const RETRY_DELAY_MS = 4000; // retry this long after a network/server failure
const POLL_MS = 10000; // check for other people's changes when idle

const STATUS_TEXT = {
  saved: 'All changes saved',
  unsaved: 'Unsaved changes',
  saving: 'Saving…',
  offline: 'Can’t reach the server — retrying…',
  conflict: 'Not saved — someone else edited this',
  error: 'Not saved',
};

export default function EditorPage({ id, user, navigate, notify, onSignOut }) {
  const [doc, setDoc] = useState(null); // latest server metadata (title, role, owner, collaborators…)
  const [loadError, setLoadError] = useState(null);
  const [title, setTitle] = useState('');
  const [status, setStatusState] = useState('saved');
  const [conflict, setConflict] = useState(null); // the newer server version, when a save is rejected
  const [shareOpen, setShareOpen] = useState(false);

  // Refs hold the save machinery so editor callbacks never see stale state.
  const statusRef = useRef('saved');
  const versionRef = useRef(null);
  const titleRef = useRef('');
  const editCount = useRef(0); // bumps on every local change
  const savedCount = useRef(0); // value of editCount at the last successful save
  const saving = useRef(false);
  const timer = useRef(null);
  const changedRef = useRef(() => {});

  const setStatus = (s) => { statusRef.current = s; setStatusState(s); };
  const hasUnsaved = () => editCount.current !== savedCount.current;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true },
      }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
    ],
    editable: false,
    content: '',
    onUpdate: () => changedRef.current(),
  }, []);

  // ---------- load ----------

  const applyServerDoc = useCallback((document) => {
    setDoc(document);
    setTitle(document.title);
    titleRef.current = document.title;
    versionRef.current = document.version;
    if (editor) {
      // Keep the caret roughly where it was when we swap in newer content.
      const { from, to } = editor.state.selection;
      editor.commands.setContent(document.content, { emitUpdate: false });
      const max = editor.state.doc.content.size;
      editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
      editor.setEditable(document.role !== 'viewer');
    }
    savedCount.current = editCount.current;
    setStatus('saved');
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    api.getDocument(id)
      .then(({ document }) => { if (!cancelled) applyServerDoc(document); })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) onSignOut();
        else setLoadError(err);
      });
    return () => { cancelled = true; };
  }, [id, editor, applyServerDoc, onSignOut]);

  // ---------- save ----------

  const saveNow = useCallback(async () => {
    clearTimeout(timer.current);
    if (!editor || saving.current || !hasUnsaved()) return;
    if (['conflict', 'error'].includes(statusRef.current)) return;

    const countAtStart = editCount.current;
    saving.current = true;
    setStatus('saving');
    try {
      const { document } = await api.saveDocument(id, {
        title: titleRef.current.trim() || 'Untitled document',
        content: editor.getHTML(),
        baseVersion: versionRef.current,
      });
      versionRef.current = document.version;
      savedCount.current = countAtStart;
      setDoc(document);
      setStatus(hasUnsaved() ? 'unsaved' : 'saved');
    } catch (err) {
      if (err.status === 409) {
        setConflict(err.data.document);
        setStatus('conflict');
      } else if (err.status === 0 || err.status >= 500) {
        setStatus('offline');
      } else if (err.status === 401) {
        onSignOut();
      } else {
        setStatus('error');
        notify(err.message, 'error');
      }
    } finally {
      saving.current = false;
      // Keep going if more edits arrived mid-save, or retry after a network blip.
      if (statusRef.current === 'offline') timer.current = setTimeout(saveNow, RETRY_DELAY_MS);
      else if (hasUnsaved() && statusRef.current === 'unsaved') timer.current = setTimeout(saveNow, SAVE_DELAY_MS);
    }
  }, [editor, id, notify, onSignOut]);

  changedRef.current = () => {
    editCount.current += 1;
    if (!['conflict', 'error', 'offline'].includes(statusRef.current)) setStatus(saving.current ? 'saving' : 'unsaved');
    clearTimeout(timer.current);
    timer.current = setTimeout(saveNow, SAVE_DELAY_MS);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // Ctrl/Cmd+S saves immediately; warn before closing the tab with unsaved work.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveNow();
      }
    };
    const onBeforeUnload = (e) => {
      if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [saveNow]);

  // ---------- pick up other people's changes ----------
  // Not real-time collaboration: while you have no unsaved edits, we poll and
  // quietly load newer versions so collaborators rarely hit a conflict.

  useEffect(() => {
    if (!doc) return undefined;
    const poll = setInterval(async () => {
      if (document.hidden || saving.current || hasUnsaved() || statusRef.current !== 'saved') return;
      try {
        const { document: latest } = await api.getDocument(id);
        if (latest.version !== versionRef.current && !hasUnsaved() && !saving.current) {
          applyServerDoc(latest);
          if (latest.updatedBy && latest.updatedBy !== user.name) notify(`Updated with ${latest.updatedBy}’s latest changes`, 'info');
        } else if (latest.role !== doc.role || latest.collaborators.length !== doc.collaborators.length) {
          setDoc((d) => ({ ...d, role: latest.role, collaborators: latest.collaborators }));
          editor?.setEditable(latest.role !== 'viewer');
        }
      } catch (err) {
        if (err.status === 404) {
          setLoadError(err);
        }
      }
    }, POLL_MS);
    return () => clearInterval(poll);
  }, [doc, id, editor, applyServerDoc, notify, user.name]);

  // ---------- actions ----------

  const onTitleChange = (value) => {
    setTitle(value);
    titleRef.current = value;
    changedRef.current();
  };

  const finishTitle = () => {
    if (!titleRef.current.trim()) onTitleChange('Untitled document');
  };

  const goHome = async () => {
    await saveNow();
    if (hasUnsaved() && !window.confirm('Some changes are not saved yet. Leave anyway?')) return;
    navigate('/');
  };

  const resolveConflict = (keep) => {
    const theirs = conflict;
    setConflict(null);
    if (keep === 'theirs') {
      applyServerDoc(theirs);
      notify('Loaded the latest version.', 'info');
    } else {
      // Rebase our version on top of theirs and save it (this replaces their changes).
      versionRef.current = theirs.version;
      setStatus('unsaved');
      saveNow();
    }
  };

  // ---------- render ----------

  if (loadError) {
    return (
      <div className="app-shell">
        <header className="topbar"><Logo onClick={() => navigate('/')} /></header>
        <div className="center-screen">
          <div className="empty-state">
            <h1>{loadError.status === 404 ? 'Document not available' : 'Could not open this document'}</h1>
            <p className="muted">
              {loadError.status === 404
                ? 'It may have been deleted, or it hasn’t been shared with you.'
                : loadError.message}
            </p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>Back to documents</button>
          </div>
        </div>
      </div>
    );
  }

  const role = doc?.role;
  const canEdit = role && role !== 'viewer';

  return (
    <div className="app-shell editor-shell">
      <header className="editor-header">
        <div className="editor-header-left">
          <button type="button" className="icon-btn" onClick={goHome} aria-label="Back to documents" title="Back to documents">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <div className="title-block">
            <input
              className="title-input"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              onBlur={finishTitle}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus(); } }}
              readOnly={!canEdit}
              maxLength={200}
              aria-label="Document title"
              placeholder="Untitled document"
            />
            <div className="doc-subline">
              {role && <RoleBadge role={role} />}
              {doc && role !== 'owner' && <span className="muted">Owner: {doc.owner.name}</span>}
              <span className={`save-status ${canEdit ? `status-${status}` : ''}`} aria-live="polite">
                {canEdit ? STATUS_TEXT[status] : 'Read-only'}
                {status === 'saved' && doc?.updatedBy && (
                  <span className="muted"> · last edit by {doc.updatedBy === user.name ? 'you' : doc.updatedBy} {timeAgo(doc.updatedAt)}</span>
                )}
              </span>
              {status === 'error' && (
                <button type="button" className="link-btn" onClick={() => { setStatus('unsaved'); saveNow(); }}>Try again</button>
              )}
            </div>
          </div>
        </div>
        <div className="editor-header-right">
          <div className="avatars" aria-label="People with access">
            {doc && [doc.owner, ...doc.collaborators]
              .filter((p) => p.id !== user.id)
              .slice(0, 4)
              .map((p) => <Avatar key={p.id} name={`${p.name} (${p.id === doc.owner.id ? 'owner' : p.role})`} size={28} />)}
          </div>
          {doc && (
            <button type="button" className="btn btn-primary" onClick={() => setShareOpen(true)}>
              {role === 'owner' ? 'Share' : 'Sharing'}
            </button>
          )}
          <Avatar name={user.name} />
        </div>
      </header>

      {canEdit && <Toolbar editor={editor} />}

      {conflict && (
        <div className="banner banner-warning" role="alert">
          <span>
            <strong>{conflict.updatedBy || 'Someone'}</strong> saved a newer version while you were editing.
            Your latest changes have <strong>not</strong> been saved.
          </span>
          <span className="banner-actions">
            <button type="button" className="btn btn-sm" onClick={() => resolveConflict('theirs')}>Load their version</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => resolveConflict('mine')}>Overwrite with mine</button>
          </span>
        </div>
      )}
      {role === 'viewer' && (
        <div className="banner banner-info">You have view-only access. Ask {doc.owner.name} for edit access.</div>
      )}

      <main className="page-scroller" onMouseDown={(e) => {
        // Clicking the grey area around the page focuses the end of the document.
        if (e.target === e.currentTarget && canEdit) { e.preventDefault(); editor?.commands.focus('end'); }
      }}>
        <article className={`page ${doc ? '' : 'is-loading'}`}>
          {!doc && <div className="spinner" aria-label="Loading document" />}
          <EditorContent editor={editor} className="editor-content" />
        </article>
      </main>

      {shareOpen && doc && (
        <ShareDialog
          doc={doc}
          isOwner={role === 'owner'}
          notify={notify}
          onClose={() => setShareOpen(false)}
          onCollaboratorsChange={(collaborators) => setDoc((d) => ({ ...d, collaborators }))}
        />
      )}
    </div>
  );
}
