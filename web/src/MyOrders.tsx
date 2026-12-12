import { formatQty, type Area, type Contribution } from './api.ts';
import { AREA_LABEL } from './areas.ts';

const time = new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });

function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? time.format(d) : `${day.format(d)} · ${time.format(d)}`;
}

export function MyOrders({ area, contributions }: { area: Area; contributions: Contribution[] | null }) {
  return (
    <section className="card">
      <h2 className="card__title">Últimos pedidos de {AREA_LABEL[area]}</h2>
      {contributions === null ? (
        <p className="muted">Cargando…</p>
      ) : contributions.length === 0 ? (
        <p className="muted">Todavía no hay pedidos. Lo que agregues aparecerá aquí.</p>
      ) : (
        <ul className="orders">
          {contributions.map((c) => (
            <li key={c.id} className="order">
              <div className="order__main">
                <span className="order__product">{c.productName}</span>
                <span className="order__qty">
                  {formatQty(c.quantity)} {c.unit}
                </span>
              </div>
              <div className="order__meta">
                <span className={c.supplierName ? '' : 'order__unassigned'}>{c.supplierName ?? 'Por asignar'}</span>
                <span>{when(c.createdAt)}</span>
                <span className={`pill pill--${c.status}`}>{c.status === 'pending' ? 'Pendiente' : 'Comprado'}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
