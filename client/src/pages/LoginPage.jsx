import { useState } from 'react';
import { api } from '../api.js';
import { Avatar, Logo, ROLE_LABEL } from '../components/common.jsx';

const DEMO_PASSWORD = 'demo1234';
const DEMO_ACCOUNTS = [
  { name: 'Alice Owner', email: 'alice@example.com', hint: 'Owns "Welcome to Folio"' },
  { name: 'Bob Editor', email: 'bob@example.com', hint: `${ROLE_LABEL.editor} on Alice's document` },
  { name: 'Carol Viewer', email: 'carol@example.com', hint: `${ROLE_LABEL.viewer} on Alice's document` },
];

export default function LoginPage({ onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const signIn = async (e, p) => {
    setBusy(true);
    setError('');
    try {
      const { user } = await api.login(e, p);
      onSignedIn(user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-screen">
      <div className="login-card">
        <Logo />
        <h1>Sign in</h1>
        <p className="muted">A lightweight collaborative document editor.</p>

        <form
          onSubmit={(ev) => { ev.preventDefault(); signIn(email, password); }}
          className="stack"
          noValidate
        >
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="username" value={email} onChange={(ev) => setEmail(ev.target.value)} required />
          </label>
          <label className="field">
            <span>Password</span>
            <input type="password" autoComplete="current-password" value={password} onChange={(ev) => setPassword(ev.target.value)} required />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>

        <div className="demo-accounts">
          <p className="demo-title">Demo accounts <span className="muted">· password <code>{DEMO_PASSWORD}</code></span></p>
          {DEMO_ACCOUNTS.map((a) => (
            <button
              key={a.email}
              type="button"
              className="demo-account"
              disabled={busy}
              onClick={() => signIn(a.email, DEMO_PASSWORD)}
            >
              <Avatar name={a.name} size={30} />
              <span className="demo-account-text">
                <strong>{a.name}</strong>
                <span>{a.email} · {a.hint}</span>
              </span>
              <span className="demo-go">Sign in →</span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
