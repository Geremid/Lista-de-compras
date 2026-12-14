import { useState } from 'react';
import { formatQty, type PendingList, type PendingRow, type Supplier } from '../api.ts';
import { AREA_LABEL } from '../areas.ts';
import { when } from '../format.ts';

interface Props {
  pending: PendingList | null;
  suppliers: Supplier[];
  onConfirm: (row: PendingRow) => Promise<void>;
  onAssign: (productId: string, supplierId: string) => Promise<boolean>;
}

export function PendingTab({ pending, suppliers, onConfirm, onAssign }: Props) {
  if (!pending) return <p className="muted">Cargando…</p>;
  if (pending.urgent.length === 0 && pending.unassigned.length === 0 && pending.suppliers.length === 0) {
    return (
      <section className="card empty">
        <strong>No hay pendientes</strong>
        <p className="muted">Lo que pidan Cocina y Sala aparecerá aquí al instante.</p>
      </section>
    );
  }

  return (
    <div className="blocks">
      {pending.urgent.length > 0 && (
        <section className="card block block--urgent">
          <header className="block__head">
            <div>
              <h2 className="block__title">Urgente</h2>
              <p className="block__sub">Cocina o Sala lo marcaron como urgente. Resuélvelo primero.</p>
            </div>
          </header>
          <ul className="rows">
            {pending.urgent.map((row) => (
              <CheckRow key={row.key} row={row} onConfirm={onConfirm} showSupplier />
            ))}
          </ul>
        </section>
      )}

      {pending.unassigned.length > 0 && (
        <section className="card block block--unassigned">
          <header className="block__head">
            <div>
              <h2 className="block__title">Por asignar</h2>
              <p className="block__sub">Productos nuevos: elige dónde comprarlos y se recordará para los próximos pedidos.</p>
            </div>
          </header>
          <ul className="rows">
            {pending.unassigned.map((row) => (
              <UnassignedRow key={row.key} row={row} suppliers={suppliers} onAssign={onAssign} />
            ))}
          </ul>
        </section>
      )}

      {pending.suppliers.map((s) => (
        <section key={s.id} className="card block">
          <header className="block__head">
            <div>
              <h2 className="block__title">{s.name}</h2>
              <p className="block__sub">
                {s.rows.length} {s.rows.length === 1 ? 'producto' : 'productos'}
              </p>
            </div>
            {s.phone && (
              <a className="btn btn--call" href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>
                Llamar
              </a>
            )}
          </header>
          <ul className="rows">
            {s.rows.map((row) => (
              <CheckRow key={row.key} row={row} onConfirm={onConfirm} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Detail({ row }: { row: PendingRow }) {
  return (
    <ul className="detail">
      {row.items.map((i) => (
        <li key={i.id}>
          <span className={`area-dot area-dot--${i.area}`}>{AREA_LABEL[i.area]}</span>
          <span className="detail__qty">
            {formatQty(i.quantity)} {row.unit}
          </span>
          <span className="muted">{when(i.createdAt)}</span>
          {i.urgent && <span className="pill pill--urgent">Urgente</span>}
          {i.restored && <span className="pill pill--restored">Restaurado</span>}
        </li>
      ))}
    </ul>
  );
}

function CheckRow({
  row,
  onConfirm,
  showSupplier = false,
}: {
  row: PendingRow;
  onConfirm: (row: PendingRow) => Promise<void>;
  /** En el bloque Urgente cada fila indica dónde comprarla. */
  showSupplier?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const label = `${row.productName}, ${formatQty(row.quantity)} ${row.unit}`;

  return (
    <li className={`row ${busy ? 'row--busy' : ''}`}>
      <div className="row__main">
        <input
          type="checkbox"
          className="check"
          checked={busy}
          disabled={busy}
          aria-label={`Confirmar ${label}`}
          onChange={async () => {
            setBusy(true);
            // La confirmación lleva exactamente los aportes de esta fila tal como se ven ahora.
            await onConfirm(row);
            setBusy(false);
          }}
        />
        <span className="row__product">
          {row.productName}
          {showSupplier && (
            <span className="row__supplier">
              {row.supplierName}
              {row.supplierPhone && (
                <a className="row__call" href={`tel:${row.supplierPhone.replace(/[^\d+]/g, '')}`}>
                  Llamar
                </a>
              )}
            </span>
          )}
        </span>
        <button
          type="button"
          className="row__qty"
          aria-expanded={open}
          aria-label={`${label}. Ver detalle por área`}
          onClick={() => setOpen((o) => !o)}
        >
          {formatQty(row.quantity)} {row.unit}
          <span className="row__caret" aria-hidden>
            {open ? '▴' : '▾'}
          </span>
        </button>
      </div>
      {open && <Detail row={row} />}
    </li>
  );
}

function UnassignedRow({
  row,
  suppliers,
  onAssign,
}: {
  row: PendingRow;
  suppliers: Supplier[];
  onAssign: (productId: string, supplierId: string) => Promise<boolean>;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <li className="row">
      <div className="row__main">
        <span className="row__product">
          {row.productName}
          {row.urgent && <span className="pill pill--urgent row__badge">Urgente</span>}
        </span>
        <span className="row__qty row__qty--static">
          {formatQty(row.quantity)} {row.unit}
        </span>
      </div>
      <Detail row={row} />
      {suppliers.length === 0 ? (
        <p className="msg msg--hint">Aún no hay lugares de compra. Agrega uno en la pestaña Catálogo para asignarlo.</p>
      ) : (
      <div className="assign">
        <select
          className="input input--select input--placeholder"
          aria-label={`Lugar de compra para ${row.productName}`}
          required
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
        >
          {/* Indicación, no opción: oculta en la lista desplegable. */}
          <option value="" disabled hidden>
            Elegir lugar de compra…
          </option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn--primary"
          disabled={!supplierId || busy}
          onClick={async () => {
            setBusy(true);
            await onAssign(row.productId, supplierId);
            setBusy(false);
          }}
        >
          {busy ? 'Moviendo…' : 'Mover'}
        </button>
      </div>
      )}
    </li>
  );
}
