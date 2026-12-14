import { useMemo, useState, type FormEvent } from 'react';
import { DEFAULT_SUPPLIER_ID, normalize, type Product, type ProductInput, type Supplier } from '../api.ts';
import type { Catalog } from './OwnerScreen.tsx';

interface Props {
  catalog: Catalog;
  onSaveProduct: (id: string | null, input: ProductInput) => Promise<boolean>;
  onSaveSupplier: (id: string | null, input: { name: string; phone: string }) => Promise<boolean>;
  onDeleteProduct: (p: Product) => Promise<void>;
  onDeleteSupplier: (s: Supplier) => Promise<void>;
}

export function CatalogTab({ catalog, onSaveProduct, onSaveSupplier, onDeleteProduct, onDeleteSupplier }: Props) {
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
        <SupplierRow supplier={null} onSave={onSaveSupplier} />
        <ul className="edit-list">
          {catalog.suppliers.map((s) => (
            <SupplierRow
              key={`${s.id}:${s.name}:${s.phone ?? ''}`}
              supplier={s}
              onSave={onSaveSupplier}
              onDelete={s.id === DEFAULT_SUPPLIER_ID ? undefined : onDeleteSupplier}
            />
          ))}
        </ul>
      </section>

      <section className="card">
        <h2 className="card__title">Productos</h2>
        <ProductRow product={null} catalog={catalog} onSave={onSaveProduct} />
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
              onDelete={onDeleteProduct}
            />
          ))}
          {products.length === 0 && (
            <li className="muted">
              {filter ? 'Ningún producto coincide.' : 'Aún no hay productos. Se crean solos cuando Cocina o Sala los piden.'}
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}

/** Fila editable; con supplier=null funciona como formulario de alta. */
function SupplierRow({
  supplier,
  onSave,
  onDelete,
}: {
  supplier: Supplier | null;
  onSave: (id: string | null, input: { name: string; phone: string }) => Promise<boolean>;
  /** Sin onDelete no hay botón ✕ (formulario de alta y Tienda por defecto). */
  onDelete?: (s: Supplier) => Promise<void>;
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
        <div className="edit-row__actions">
          <button className={`btn ${supplier ? 'btn--primary' : 'btn--add'}`} disabled={!dirty || busy}>
            {supplier ? 'Guardar' : 'Agregar'}
          </button>
          {supplier && onDelete && (
            <DeleteButton
              label={supplier.name}
              question={`¿Eliminar el lugar de compra «${supplier.name}»? Sus productos y pedidos pendientes pasarán a Por asignar.`}
              disabled={busy}
              onDelete={async () => {
                setBusy(true);
                await onDelete(supplier);
                setBusy(false);
              }}
            />
          )}
        </div>
      </form>
    </Tag>
  );
}

/** Botón cuadrado rojo con ✕. Pide confirmación antes de eliminar. */
function DeleteButton({
  label,
  question,
  disabled,
  onDelete,
}: {
  label: string;
  question: string;
  disabled: boolean;
  onDelete: () => Promise<void>;
}) {
  return (
    <button
      type="button"
      className="btn btn--delete"
      aria-label={`Eliminar ${label}`}
      title="Eliminar"
      disabled={disabled}
      onClick={() => {
        if (window.confirm(question)) void onDelete();
      }}
    >
      <span aria-hidden>✕</span>
    </button>
  );
}

function ProductRow({
  product,
  catalog,
  onSave,
  onDelete,
}: {
  product: Product | null;
  catalog: Catalog;
  onSave: (id: string | null, input: ProductInput) => Promise<boolean>;
  onDelete?: (p: Product) => Promise<void>;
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
        <div className="edit-row__actions">
          <button className={`btn ${product ? 'btn--primary' : 'btn--add'}`} disabled={!dirty || busy}>
            {product ? 'Guardar' : 'Agregar'}
          </button>
          {product && onDelete && (
            <DeleteButton
              label={product.name}
              question={`¿Eliminar «${product.name}» del catálogo?`}
              disabled={busy}
              onDelete={async () => {
                setBusy(true);
                await onDelete(product);
                setBusy(false);
              }}
            />
          )}
        </div>
      </form>
    </Tag>
  );
}
