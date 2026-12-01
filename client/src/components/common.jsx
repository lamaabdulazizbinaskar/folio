// Small shared UI pieces.

export function Logo({ onClick }) {
  return (
    <button type="button" className="logo" onClick={onClick} aria-label="Folio home">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="5" y="3" width="22" height="26" rx="3" fill="var(--accent)" />
        <rect x="10" y="10" width="12" height="2" rx="1" fill="white" />
        <rect x="10" y="15" width="12" height="2" rx="1" fill="white" />
        <rect x="10" y="20" width="8" height="2" rx="1" fill="white" />
      </svg>
      <span>Folio</span>
    </button>
  );
}

export function Avatar({ name, size = 32 }) {
  const initials = (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  let hash = 0;
  for (const ch of name || '') hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      className="avatar"
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hash} 55% 45%)` }}
    >
      {initials}
    </span>
  );
}

export function UserMenu({ user, onSignOut }) {
  return (
    <div className="user-menu">
      <Avatar name={user.name} />
      <div className="user-menu-text">
        <strong>{user.name}</strong>
        <span>{user.email}</span>
      </div>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onSignOut}>Sign out</button>
    </div>
  );
}

export const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'View only' };

export function RoleBadge({ role }) {
  return <span className={`badge badge-${role}`}>{ROLE_LABEL[role] ?? role}</span>;
}

export function timeAgo(iso) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
