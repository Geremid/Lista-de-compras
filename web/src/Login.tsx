import { useState, type FormEvent } from 'react';
import { api, type Area } from './api.ts';
import { AREA_LABEL } from './areas.ts';

export function Login({ onLogin }: { onLogin: (token: string, area: Area) => void }) {
  const [area, setArea] = useState<Area | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!area) return;
    setBusy(true);
    setError('');
    try {
      const { token } = await api.login(area, code);
      onLogin(token, area);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <h1 className="login__title">Pedidos de compra</h1>
      <p className="login__hint">¿Desde dónde pides?</p>

      <div className="area-picker" role="radiogroup" aria-label="Área">
        {(['cocina', 'sala'] as const).map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={area === a}
            className={`area-card area-card--${a}`}
            onClick={() => {
              setArea(a);
              setError('');
            }}
          >
            {AREA_LABEL[a]}
          </button>
        ))}
      </div>

      {area && (
        <form className="login__form" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Código de {AREA_LABEL[area]}</span>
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
          <button className={`btn btn--primary btn--${area}`} disabled={!code || busy}>
            {busy ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>
      )}
    </main>
  );
}
