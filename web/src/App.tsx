import { useEffect, useState } from 'react';
import { ApiError, api, session, type Role } from './api.ts';
import { Login } from './Login.tsx';
import { WorkerScreen } from './WorkerScreen.tsx';
import { OwnerScreen } from './owner/OwnerScreen.tsx';

const ROLE_KEY = 'pedidos.role';
const TOKEN_KEY = 'pedidos.token';

export function App() {
  const [role, setRole] = useState<Role | null>(null);
  const [checking, setChecking] = useState(Boolean(session.token));

  useEffect(() => {
    if (!session.token) return;
    api
      .me()
      .then((r) => setRole(r.role))
      .catch((err) => {
        // Solo cerramos sesión si el servidor la rechaza; sin red, mantenemos el último acceso.
        if (err instanceof ApiError && err.status === 401) session.clear();
        else setRole((localStorage.getItem(ROLE_KEY) as Role | null) ?? null);
      })
      .finally(() => setChecking(false));
  }, []);

  // Todas las pestañas de una misma dirección comparten la sesión guardada. Si otra
  // pestaña entra con otro acceso o sale, esta se actualiza para no mostrar un rol
  // distinto al que realmente usa.
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key !== TOKEN_KEY && e.key !== null) return;
      if (!session.token) return setRole(null);
      api
        .me()
        .then((r) => setRole(r.role))
        .catch((err) => {
          if (err instanceof ApiError && err.status === 401) setRole(null);
        });
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  function handleLogin(token: string, r: Role) {
    session.set(token);
    localStorage.setItem(ROLE_KEY, r);
    setRole(r);
  }

  function handleLogout() {
    session.clear();
    localStorage.removeItem(ROLE_KEY);
    setRole(null);
  }

  if (checking) return <div className="splash">Cargando…</div>;
  if (!role) return <Login onLogin={handleLogin} />;
  if (role === 'dueno') return <OwnerScreen onLogout={handleLogout} />;
  return <WorkerScreen area={role} onLogout={handleLogout} />;
}
