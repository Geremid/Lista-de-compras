import { useState } from 'react';
import { formatQty, type Purchase } from '../api.ts';
import { AREA_LABEL } from '../areas.ts';
import { when } from '../format.ts';

interface Props {
  purchases: Purchase[] | null;
  onRestore: (p: Purchase) => Promise<void>;
}

export function CompletedTab({ purchases, onRestore }: Props) {
  if (!purchases) return <p className="muted">Cargando…</p>;
  if (purchases.length === 0) {
    return (
      <section className="card empty">
        <strong>Aún no hay compras confirmadas</strong>
        <p className="muted">Al marcar una fila en Pendientes, aparece aquí.</p>
      </section>
    );
  }
  return (
    <section className="card">
      <h2 className="card__title">Últimos completados</h2>
      <ul className="history">
        {purchases.map((p) => (
          <PurchaseItem key={p.id} purchase={p} onRestore={onRestore} />
        ))}
      </ul>
    </section>
  );
}

function PurchaseItem({ purchase: p, onRestore }: { purchase: Purchase; onRestore: (p: Purchase) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const areas = p.items.map((i) => `${AREA_LABEL[i.area]} ${formatQty(i.quantity)}`).join(' · ');

  return (
    <li className={`hist ${p.restoredAt ? 'hist--restored' : ''}`}>
      <div className="hist__main">
        <div>
          <span className="hist__product">{p.productName}</span>
          <span className="hist__supplier">{p.supplierName ?? 'Sin lugar'}</span>
        </div>
        <span className="hist__qty">
          {formatQty(p.quantity)} {p.unit}
        </span>
      </div>
      <div className="hist__meta">
        <span>Confirmado {when(p.confirmedAt)}</span>
        <span className="muted">{areas}</span>
      </div>
      {p.restoredAt ? (
        <p className="hist__restored">Restaurado · {when(p.restoredAt)}</p>
      ) : (
        <button
          type="button"
          className="btn btn--warn"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(`¿${p.productName} (${formatQty(p.quantity)} ${p.unit}) no llegó? Volverá a pendientes.`)) return;
            setBusy(true);
            await onRestore(p);
            setBusy(false);
          }}
        >
          {busy ? 'Restaurando…' : 'No llegó · Restaurar'}
        </button>
      )}
    </li>
  );
}
