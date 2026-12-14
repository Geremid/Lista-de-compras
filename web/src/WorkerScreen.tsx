import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ApiError,
  NetworkError,
  api,
  formatQty,
  isValidQuantity,
  normalize,
  type Area,
  type Contribution,
  type Product,
} from './api.ts';
import { AREA_LABEL } from './areas.ts';
import { ProductPicker, type Picked } from './ProductPicker.tsx';
import { MyOrders } from './MyOrders.tsx';
import { uuid } from './uuid.ts';

interface Draft {
  /** Identificador del envío: se conserva en cada reintento y cambia con cada pedido nuevo. */
  id: string;
  product: Picked | null;
  quantity: string;
  unit: string;
  urgent: boolean;
}

type SendState = 'idle' | 'sending' | 'failed';

const emptyDraft = (): Draft => ({ id: uuid(), product: null, quantity: '', unit: '', urgent: false });
const pendingKey = (area: Area) => `pedidos.pendiente.${area}`;
const UNIT_MEMORY_KEY = 'pedidos.unidades';

function rememberedUnit(product: Picked): string {
  const memory = JSON.parse(localStorage.getItem(UNIT_MEMORY_KEY) ?? '{}') as Record<string, string>;
  return memory[normalize(product.name)] ?? product.defaultUnit ?? '';
}
function rememberUnit(product: Picked, unit: string) {
  const memory = JSON.parse(localStorage.getItem(UNIT_MEMORY_KEY) ?? '{}') as Record<string, string>;
  memory[normalize(product.name)] = unit;
  localStorage.setItem(UNIT_MEMORY_KEY, JSON.stringify(memory));
}

export function WorkerScreen({ area, onLogout }: { area: Area; onLogout: () => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [units, setUnits] = useState<string[]>([]);
  const [mine, setMine] = useState<Contribution[] | null>(null);
  const [online, setOnline] = useState(navigator.onLine);

  // Un envío que no se confirmó sobrevive a una recarga, con el mismo id.
  const [draft, setDraft] = useState<Draft>(() => {
    const saved = localStorage.getItem(pendingKey(area));
    return saved ? (JSON.parse(saved) as Draft) : emptyDraft();
  });
  const [sendState, setSendState] = useState<SendState>(() =>
    localStorage.getItem(pendingKey(area)) ? 'failed' : 'idle',
  );
  const [error, setError] = useState(() =>
    localStorage.getItem(pendingKey(area)) ? 'Este pedido no se llegó a confirmar.' : '',
  );
  const [toast, setToast] = useState('');
  const quantityRef = useRef<HTMLInputElement>(null);

  const handleAuthError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) onLogout();
    },
    [onLogout],
  );

  const loadCatalog = useCallback(() => {
    api
      .catalog()
      .then((c) => {
        setProducts(c.products);
        setUnits(c.units);
      })
      .catch(handleAuthError);
  }, [handleAuthError]);

  const loadMine = useCallback(() => {
    api
      .myContributions()
      .then((r) => setMine(r.contributions))
      .catch(handleAuthError);
  }, [handleAuthError]);

  // Carga inicial + cambios en vivo. Al reconectar se vuelve a pedir todo a la base.
  useEffect(() => {
    loadCatalog();
    loadMine();
    const es = new EventSource(api.eventsUrl());
    es.onopen = () => {
      setOnline(true);
      loadCatalog();
      loadMine();
    };
    es.onerror = () => setOnline(false);
    es.onmessage = (e) => {
      const event = JSON.parse(e.data) as { type: string; area?: Area };
      if (event.type === 'catalog.changed') loadCatalog();
      if (event.type === 'contribution.created' && event.area === area) loadMine();
      // El dueño confirmó o restauró: cambia el estado de "Últimos pedidos".
      if (event.type === 'contributions.changed') loadMine();
    };
    const offline = () => setOnline(false);
    window.addEventListener('offline', offline);
    return () => {
      es.close();
      window.removeEventListener('offline', offline);
    };
  }, [area, loadCatalog, loadMine]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const canSubmit =
    draft.product !== null && isValidQuantity(draft.quantity) && draft.unit !== '' && sendState !== 'sending';

  const send = useCallback(
    async (d: Draft) => {
      if (!d.product) return;
      setSendState('sending');
      setError('');
      localStorage.setItem(pendingKey(area), JSON.stringify(d));
      try {
        const { contribution } = await api.addContribution({
          id: d.id,
          ...(d.product.id ? { productId: d.product.id } : { productName: d.product.name }),
          quantity: d.quantity,
          unit: d.unit,
          // Un pendiente guardado por una versión anterior no tiene la marca.
          urgent: d.urgent ?? false,
        });
        localStorage.removeItem(pendingKey(area));
        rememberUnit(d.product, d.unit);
        setToast(
          `Guardado${contribution.urgent ? ' como urgente' : ''}: ${contribution.productName} · ${formatQty(contribution.quantity)} ${contribution.unit}`,
        );
        setDraft(emptyDraft());
        setSendState('idle');
        loadMine();
      } catch (err) {
        handleAuthError(err);
        if (err instanceof NetworkError) {
          // Puede que el servidor sí lo haya guardado: el reintento usa el mismo id, así no se duplica.
          setSendState('failed');
          setError('No se pudo confirmar el envío. Tus datos siguen aquí.');
        } else {
          // Error de datos: el servidor no guardó nada; se puede corregir y enviar como pedido nuevo.
          localStorage.removeItem(pendingKey(area));
          setSendState('idle');
          setDraft((cur) => ({ ...cur, id: uuid() }));
          setError((err as Error).message);
        }
      }
    },
    [area, handleAuthError, loadMine],
  );

  // Al volver la conexión, reintentar solo el envío pendiente.
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    if (online && sendState === 'failed') void send(draftRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (canSubmit) void send(draft);
  }

  function discard() {
    localStorage.removeItem(pendingKey(area));
    setDraft(emptyDraft());
    setSendState('idle');
    setError('');
    loadMine();
  }

  const locked = sendState !== 'idle';

  return (
    <div className={`worker worker--${area}`}>
      <header className="topbar">
        <div className="topbar__area">
          <span className="topbar__label">Pidiendo desde</span>
          <strong className="topbar__name">{AREA_LABEL[area]}</strong>
        </div>
        <div className="topbar__right">
          <span className={`conn ${online ? 'conn--on' : 'conn--off'}`}>{online ? 'En línea' : 'Sin conexión'}</span>
          <button className="btn btn--ghost" onClick={onLogout}>
            Salir
          </button>
        </div>
      </header>

      <main className="worker__main">
        <form className="card order-form" onSubmit={submit}>
          <h2 className="card__title">Nuevo pedido</h2>

          <ProductPicker
            key={draft.id}
            products={products}
            value={draft.product}
            disabled={locked}
            onChange={(product) => {
              setError('');
              setDraft((d) => ({ ...d, product, unit: product ? rememberedUnit(product) || d.unit : d.unit }));
              if (product) setTimeout(() => quantityRef.current?.focus(), 0);
            }}
          />

          <div className="field">
            <label className="field__label" htmlFor="qty">
              Cantidad
            </label>
            <input
              id="qty"
              ref={quantityRef}
              className="input input--qty"
              inputMode="decimal"
              placeholder="Ej. 1,5"
              autoComplete="off"
              disabled={locked}
              value={draft.quantity}
              onChange={(e) => setDraft((d) => ({ ...d, quantity: e.target.value }))}
              aria-invalid={draft.quantity !== '' && !isValidQuantity(draft.quantity)}
            />
            {draft.quantity !== '' && !isValidQuantity(draft.quantity) && (
              <span className="field__help field__help--error">Escribe un número mayor que cero.</span>
            )}
          </div>

          <fieldset className="field" disabled={locked}>
            <legend className="field__label">Unidad</legend>
            <div className="chips">
              {units.map((u) => (
                <button
                  key={u}
                  type="button"
                  className={`chip ${draft.unit === u ? 'chip--on' : ''}`}
                  aria-pressed={draft.unit === u}
                  onClick={() => setDraft((d) => ({ ...d, unit: u }))}
                >
                  {u}
                </button>
              ))}
            </div>
          </fieldset>

          <label className={`urgent-toggle ${draft.urgent ? 'urgent-toggle--on' : ''}`}>
            <input
              type="checkbox"
              checked={draft.urgent ?? false}
              disabled={locked}
              onChange={(e) => setDraft((d) => ({ ...d, urgent: e.target.checked }))}
            />
            <span className="urgent-toggle__text">
              <strong>Urgente</strong>
              <span>Aparece primero en el Panel de Compras</span>
            </span>
          </label>

          {error && (
            <p className="msg msg--error" role="alert">
              {error}
            </p>
          )}

          {sendState === 'failed' ? (
            <div className="actions">
              <button type="button" className="btn btn--primary" onClick={() => void send(draft)}>
                Reintentar
              </button>
              <button type="button" className="btn btn--ghost" onClick={discard}>
                Descartar
              </button>
            </div>
          ) : (
            <button className="btn btn--primary btn--big" disabled={!canSubmit}>
              {sendState === 'sending' ? 'Guardando…' : 'Agregar'}
            </button>
          )}
        </form>

        <MyOrders area={area} contributions={mine} />
      </main>

      <div className={`toast ${toast ? 'toast--show' : ''}`} role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
