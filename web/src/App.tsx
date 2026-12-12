import { useEffect, useState } from 'react';
import { ApiError, api, session, type Area } from './api.ts';
import { Login } from './Login.tsx';
import { WorkerScreen } from './WorkerScreen.tsx';

export function App() {
  const [role, setRole] = useState<Area | null>(null);
  const [checking, setChecking] = useState(Boolean(session.token));

  useEffect(() => {
    if (!session.token) return;
    api
      .me()
      .then((r) => setRole(r.role))
      .catch((err) => {
        // Solo cerramos sesión si el servidor la rechaza; sin red, mantenemos la última área.
        if (err instanceof ApiError && err.status === 401) session.clear();
        else setRole((localStorage.getItem('pedidos.role') as Area | null) ?? null);
      })
      .finally(() => setChecking(false));
  }, []);

  function handleLogin(token: string, area: Area) {
    session.set(token);
    localStorage.setItem('pedidos.role', area);
    setRole(area);
  }

  function handleLogout() {
    session.clear();
    localStorage.removeItem('pedidos.role');
    setRole(null);
  }

  if (checking) return <div className="splash">Cargando…</div>;
  if (!role) return <Login onLogin={handleLogin} />;
  return <WorkerScreen area={role} onLogout={handleLogout} />;
}
