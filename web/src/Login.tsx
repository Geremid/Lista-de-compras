import { useState, type FormEvent } from 'react';
import { api, type Area, type Role } from './api.ts';
import { AREA_LABEL } from './areas.ts';

export function Login({ onLogin }: { onLogin: (token: string, role: Role) => void }) {
  const [showPanel, setShowPanel] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Role | null>(null);

  async function enter(role: Role, password = '') {
    setBusy(role);
    setError('');
    try {
      const { token } = await api.login(role, password);
      onLogin(token, role);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function submitPanel(e: FormEvent) {
    e.preventDefault();
    void enter('dueno', code);
  }

  return (
    <main className="login">
      <h1 className="login__title">Pedidos de compra</h1>
      <p className="login__hint">¿Desde dónde pides?</p>

      <div className="area-picker">
        {(['cocina', 'sala'] as Area[]).map((a) => (
          <button
            key={a}
            type="button"
            className={`area-card area-card--${a}`}
            disabled={busy !== null}
            onClick={() => void enter(a)}
          >
            {busy === a ? 'Entrando…' : AREA_LABEL[a]}
          </button>
        ))}
        <button
          type="button"
          aria-expanded={showPanel}
          aria-pressed={showPanel}
          className="area-card area-card--dueno"
          onClick={() => {
            setShowPanel((v) => !v);
            setError('');
            setCode('');
          }}
        >
          Panel de Compras
        </button>
      </div>

      {showPanel && (
        <form className="login__form" onSubmit={submitPanel}>
          <label className="field">
            <span className="field__label">Contraseña del Panel de Compras</span>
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
          <button className="btn btn--primary btn--dueno" disabled={!code || busy !== null}>
            {busy === 'dueno' ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      )}

      {error && (
        <p className="msg msg--error" role="alert">
          {error}
        </p>
      )}
    </main>
  );
}
