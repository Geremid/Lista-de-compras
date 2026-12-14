import { useMemo, useState, type FormEvent } from 'react';
import { normalize, type Product, type ProductInput, type Supplier } from '../api.ts';
import type { Catalog } from './OwnerScreen.tsx';

interface Props {
  catalog: Catalog;
  onSaveProduct: (id: string | null, input: ProductInput) => Promise<boolean>;
  onSaveSupplier: (id: string | null, input: { name: string; phone: string }) => Promise<boolean>;
}

export function CatalogTab({ catalog, onSaveProduct, onSaveSupplier }: Props) {
  const [filter, setFilter] = useState('');
  const products = useMemo(() => {
    const q = normalize(filter);
    return q
      ? catalog.products.filter((p) => normalize(p.name).includes(q) || normalize(p.supplierName ?? '').includes(q))
      : catalog.products;
  }, [catalog.products, filter]);

  return (
    <div className="catalog">
      <section className="card">
        <h2 className="card__title">Lugares de compra</h2>
        <ul className="edit-list">
          {catalog.suppliers.map((s) => (
            <SupplierRow key={`${s.id}:${s.name}:${s.phone ?? ''}`} supplier={s} onSave={onSaveSupplier} />
          ))}
        </ul>
        <SupplierRow supplier={null} onSave={onSaveSupplier} />
      </section>

      <section className="card">
        <h2 className="card__title">Productos</h2>
        <input
          className="input"
          type="search"
          placeholder="Filtrar productos o lugar…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filtrar productos"
        />
        <ul className="edit-list">
          {products.map((p) => (
            <ProductRow
              key={`${p.id}:${p.name}:${p.supplierId ?? ''}:${p.defaultUnit ?? ''}`}
              product={p}
              catalog={catalog}
              onSave={onSaveProduct}
            />
          ))}
          {products.length === 0 && (
            <li className="muted">
              {filter ? 'Ningún producto coincide.' : 'Aún no hay productos. Se crean solos cuando Cocina o Sala los piden.'}
            </li>
          )}
        </ul>
        <ProductRow product={null} catalog={catalog} onSave={onSaveProduct} />
      </section>
    </div>
  );
}

/** Fila editable; con supplier=null funciona como formulario de alta. */
function SupplierRow({
  supplier,
  onSave,
}: {
  supplier: Supplier | null;
  onSave: (id: string | null, input: { name: string; phone: string }) => Promise<boolean>;
}) {
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = supplier ? name !== supplier.name || phone !== (supplier.phone ?? '') : name.trim().length >= 2;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await onSave(supplier?.id ?? null, { name, phone });
    setBusy(false);
    if (ok && !supplier) {
      setName('');
      setPhone('');
    }
  }

  const Tag = supplier ? 'li' : 'div';
  return (
    <Tag className={`edit-row ${supplier ? '' : 'edit-row--new'}`}>
      <form className="edit-row__form edit-row__form--supplier" onSubmit={submit}>
        {!supplier && <span className="edit-row__new-label">Agregar lugar de compra</span>}
        <input
          className="input edit-row__name"
          placeholder="Nombre"
          aria-label="Nombre del lugar"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="input"
          type="tel"
          placeholder="Teléfono (opcional)"
          aria-label="Teléfono"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button className={`btn ${supplier ? 'btn--primary' : 'btn--add'}`} disabled={!dirty || busy}>
          {supplier ? 'Guardar' : 'Agregar'}
        </button>
      </form>
    </Tag>
  );
}

function ProductRow({
  product,
  catalog,
  onSave,
}: {
  product: Product | null;
  catalog: Catalog;
  onSave: (id: string | null, input: ProductInput) => Promise<boolean>;
}) {
  const [name, setName] = useState(product?.name ?? '');
  const [supplierId, setSupplierId] = useState(product?.supplierId ?? '');
  const [unit, setUnit] = useState(product?.defaultUnit ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = product
    ? name !== product.name || supplierId !== (product.supplierId ?? '') || unit !== (product.defaultUnit ?? '')
    : name.trim().length >= 2;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await onSave(product?.id ?? null, { name, supplierId: supplierId || null, defaultUnit: unit || null });
    setBusy(false);
    if (ok && !product) {
      setName('');
      setSupplierId('');
      setUnit('');
    }
  }

  const Tag = product ? 'li' : 'div';
  return (
    <Tag className={`edit-row ${product ? '' : 'edit-row--new'} ${product && !product.supplierId ? 'edit-row--warn' : ''}`}>
      <form className="edit-row__form" onSubmit={submit}>
        {!product && <span className="edit-row__new-label">Agregar producto</span>}
        <input
          className="input edit-row__name"
          placeholder="Producto"
          aria-label="Nombre del producto"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className="input input--select"
          aria-label="Lugar de compra habitual"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
        >
          <option value="">Por asignar</option>
          {catalog.suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          className="input input--select"
          aria-label="Unidad sugerida"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          <option value="">Sin unidad</option>
          {catalog.units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
        <button className={`btn ${product ? 'btn--primary' : 'btn--add'}`} disabled={!dirty || busy}>
          {product ? 'Guardar' : 'Agregar'}
        </button>
      </form>
    </Tag>
  );
}
