import { formatQty, type Area, type Contribution } from './api.ts';
import { AREA_LABEL } from './areas.ts';
import { when } from './format.ts';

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
                {c.urgent && c.status === 'pending' && <span className="pill pill--urgent">Urgente</span>}
                <span className={`pill pill--${c.status}`}>
                  {c.status === 'completed' ? 'Comprado' : c.restored ? 'Pendiente · no llegó' : 'Pendiente'}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
