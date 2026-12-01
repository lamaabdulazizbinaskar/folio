import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Avatar, RoleBadge } from './common.jsx';

export default function ShareDialog({ doc, isOwner, onClose, onCollaboratorsChange, notify }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState([]);
  const emailInput = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    emailInput.current?.focus();
    if (isOwner) api.users().then((d) => setPeople(d.users)).catch(() => {});
    const onKey = (e) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOwner]);

  const collaborators = doc.collaborators;
  const suggestions = people.filter((p) => !collaborators.some((c) => c.id === p.id));

  const share = async (targetEmail, targetRole, { quiet } = {}) => {
    setBusy(true);
    setError('');
    try {
      const { collaborators: next } = await api.share(doc.id, targetEmail, targetRole);
      onCollaboratorsChange(next);
      if (!quiet) {
        notify(`Shared with ${targetEmail}`, 'success');
        setEmail('');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (person) => {
    setBusy(true);
    try {
      const { collaborators: next } = await api.unshare(doc.id, person.id);
      onCollaboratorsChange(next);
      notify(`Removed ${person.name}`, 'success');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2 id="share-title">Share “{doc.title}”</h2>

        {isOwner ? (
          <form
            className="share-form"
            onSubmit={(e) => { e.preventDefault(); share(email.trim(), role); }}
            noValidate
          >
            <input
              ref={emailInput}
              type="email"
              placeholder="Add people by email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(''); }}
              aria-label="Email address"
            />
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Access level">
              <option value="editor">Can edit</option>
              <option value="viewer">View only</option>
            </select>
            <button className="btn btn-primary" disabled={busy || !email.trim()}>Share</button>
          </form>
        ) : (
          <p className="muted">Only {doc.owner.name} (the owner) can change who has access.</p>
        )}

        {isOwner && suggestions.length > 0 && (
          <p className="suggestions">
            <span className="muted">Demo accounts:</span>
            {suggestions.map((p) => (
              <button key={p.id} type="button" className="chip" onClick={() => setEmail(p.email)}>
                {p.email}
              </button>
            ))}
          </p>
        )}

        {error && <p className="form-error" role="alert">{error}</p>}

        <h3>People with access</h3>
        <ul className="people">
          <li>
            <Avatar name={doc.owner.name} size={30} />
            <span className="person"><strong>{doc.owner.name}</strong><span>{doc.owner.email}</span></span>
            <RoleBadge role="owner" />
          </li>
          {collaborators.map((p) => (
            <li key={p.id}>
              <Avatar name={p.name} size={30} />
              <span className="person"><strong>{p.name}</strong><span>{p.email}</span></span>
              {isOwner ? (
                <span className="person-actions">
                  <select
                    value={p.role}
                    disabled={busy}
                    aria-label={`Access for ${p.name}`}
                    onChange={(e) => share(p.email, e.target.value, { quiet: true })}
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">View only</option>
                  </select>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(p)}>
                    Remove
                  </button>
                </span>
              ) : (
                <RoleBadge role={p.role} />
              )}
            </li>
          ))}
        </ul>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
