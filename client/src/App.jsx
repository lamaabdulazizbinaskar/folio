import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import LoginPage from './pages/LoginPage.jsx';
import HomePage from './pages/HomePage.jsx';
import EditorPage from './pages/EditorPage.jsx';
import { Toasts, useToasts } from './components/Toasts.jsx';

// Two routes are enough: "/" (document list) and "/d/:id" (editor).
function parseRoute(pathname) {
  const match = pathname.match(/^\/d\/([\w-]+)\/?$/);
  return match ? { name: 'editor', id: match[1] } : { name: 'home' };
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = still checking the session
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const { toasts, notify, dismiss } = useToasts();

  const navigate = useCallback((path) => {
    if (path !== window.location.pathname) window.history.pushState(null, '', path);
    setRoute(parseRoute(path));
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    api.me().then((d) => setUser(d.user)).catch(() => setUser(null));
  }, []);

  // Stable identity matters: pages use it in effect dependencies.
  const signOut = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
  }, []);

  let page;
  if (user === undefined) {
    page = <div className="center-screen"><div className="spinner" aria-label="Loading" /></div>;
  } else if (!user) {
    // After signing in we stay on the same URL, so a shared /d/:id link still opens.
    page = <LoginPage onSignedIn={setUser} />;
  } else if (route.name === 'editor') {
    page = (
      <EditorPage key={route.id} id={route.id} user={user} navigate={navigate} notify={notify} onSignOut={signOut} />
    );
  } else {
    page = <HomePage user={user} navigate={navigate} notify={notify} onSignOut={signOut} />;
  }

  return (
    <>
      {page}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </>
  );
}
