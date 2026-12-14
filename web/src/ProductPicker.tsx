import { useMemo, useState } from 'react';
import { normalize, type Product } from './api.ts';

/** Producto elegido del catálogo (con id) o escrito como nuevo (sin id, queda "Por asignar"). */
export interface Picked {
  id?: string;
  name: string;
  supplierName: string | null;
  defaultUnit: string | null;
}

interface Props {
  products: Product[];
  value: Picked | null;
  disabled?: boolean;
  onChange: (p: Picked | null) => void;
}

export function ProductPicker({ products, value, disabled, onChange }: Props) {
  const [query, setQuery] = useState('');
  const q = normalize(query);

  const matches = useMemo(() => {
    if (!q) return products.slice(0, 8);
    return products
      .filter((p) => normalize(p.name).includes(q) || normalize(p.supplierName ?? '').includes(q))
      .sort((a, b) => Number(!normalize(a.name).startsWith(q)) - Number(!normalize(b.name).startsWith(q)))
      .slice(0, 8);
  }, [products, q]);

  const exact = products.find((p) => normalize(p.name) === q);
  const canCreate = q.length >= 2 && !exact;

  if (value) {
    return (
      <div className="field">
        <span className="field__label">Producto</span>
        <div className="picked">
          <div>
            <strong className="picked__name">{value.name}</strong>
            <span className={`picked__supplier ${value.supplierName ? '' : 'picked__supplier--none'}`}>
              {value.supplierName ?? (value.id ? 'Por asignar' : 'Producto nuevo · Por asignar')}
            </span>
          </div>
          {!disabled && (
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => {
                onChange(null);
                setQuery('');
              }}
            >
              Cambiar
            </button>
          )}
        </div>
      </div>
    );
  }

  const pick = (p: Product) =>
    onChange({ id: p.id, name: p.name, supplierName: p.supplierName, defaultUnit: p.defaultUnit });

  return (
    <div className="field">
      <label className="field__label" htmlFor="product-search">
        Producto
      </label>
      <input
        id="product-search"
        className="input"
        type="search"
        placeholder="Escribe o busca un producto…"
        autoComplete="off"
        disabled={disabled}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (exact) pick(exact);
          else if (matches.length === 1) pick(matches[0]);
        }}
      />
      <ul className="suggestions" aria-label="Productos">
        {matches.map((p) => (
          <li key={p.id}>
            <button type="button" className="suggestion" onClick={() => pick(p)}>
              <span className="suggestion__name">{p.name}</span>
              <span className={`suggestion__supplier ${p.supplierName ? '' : 'suggestion__supplier--none'}`}>
                {p.supplierName ?? 'Por asignar'}
              </span>
            </button>
          </li>
        ))}
        {canCreate && (
          <li>
            <button
              type="button"
              className="suggestion suggestion--new"
              onClick={() => onChange({ name: query.replace(/\s+/g, ' ').trim(), supplierName: null, defaultUnit: null })}
            >
              <span className="suggestion__name">+ Agregar «{query.trim()}»</span>
              <span className="suggestion__supplier">Producto nuevo · el dueño elegirá dónde comprarlo</span>
            </button>
          </li>
        )}
        {q && matches.length === 0 && !canCreate && <li className="suggestions__empty">Escribe al menos 2 letras.</li>}
        {!q && products.length === 0 && (
          <li className="suggestions__empty">Escribe lo que necesitas. La primera vez se guarda como producto nuevo.</li>
        )}
      </ul>
    </div>
  );
}
