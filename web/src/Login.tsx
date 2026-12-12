import { useState, type FormEvent } from 'react';
import { api, type Role } from './api.ts';
import { ROLE_LABEL } from './areas.ts';

export function Login({ onLogin }: { onLogin: (token: string, role: Role) => void }) {
  const [role, setRole] = useState<Role | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!role) return;
    setBusy(true);
    setError('');
    try {
      const { token } = await api.login(role, code);
      onLogin(token, role);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const choose = (r: Role) => {
    setRole(r);
    setError('');
    setCode('');
  };

  return (
    <main className="login">
      <h1 className="login__title">Pedidos de compra</h1>
      <p className="login__hint">¿Desde dónde pides?</p>

      <div className="area-picker" role="radiogroup" aria-label="Acceso">
        {(['cocina', 'sala'] as const).map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={role === a}
            className={`area-card area-card--${a}`}
            onClick={() => choose(a)}
          >
            {ROLE_LABEL[a]}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={role === 'dueno'}
          className="area-card area-card--dueno"
          onClick={() => choose('dueno')}
        >
          Dueño · Panel de compras
        </button>
      </div>

      {role && (
        <form className="login__form" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Código de {ROLE_LABEL[role]}</span>
            <input
              className="input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error && <p className="msg msg--error">{error}</p>}
          <button className={`btn btn--primary btn--${role}`} disabled={!code || busy}>
            {busy ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      )}
    </main>
  );
}
