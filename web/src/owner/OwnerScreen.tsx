import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, formatQty, type PendingList, type PendingRow, type Product, type ProductInput, type Purchase, type Supplier } from '../api.ts';
import { useLive } from '../live.ts';
import { PendingTab } from './PendingTab.tsx';
import { CompletedTab } from './CompletedTab.tsx';
import { CatalogTab } from './CatalogTab.tsx';

type Tab = 'pendientes' | 'completados' | 'catalogo';
export interface Catalog {
  units: string[];
  products: Product[];
  suppliers: Supplier[];
}
interface Notice {
  kind: 'ok' | 'error';
  text: string;
}

export function OwnerScreen({ onLogout }: { onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('pendientes');
  const [pending, setPending] = useState<PendingList | null>(null);
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [catalog, setCatalog] = useState<Catalog>({ units: [], products: [], suppliers: [] });
  const [notice, setNotice] = useState<Notice | null>(null);

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) return onLogout();
      setNotice({ kind: 'error', text: (err as Error).message });
    },
    [onLogout],
  );

  const loadPending = useCallback(() => api.pending().then(setPending).catch(fail), [fail]);
  const loadPurchases = useCallback(() => api.purchases().then((r) => setPurchases(r.purchases)).catch(fail), [fail]);
  const loadCatalog = useCallback(() => api.catalog().then(setCatalog).catch(fail), [fail]);
  const loadAll = useCallback(() => {
    loadPending();
    loadPurchases();
    loadCatalog();
  }, [loadPending, loadPurchases, loadCatalog]);

  useEffect(loadAll, [loadAll]);

  const online = useLive((e) => {
    if (e.type === 'catalog.changed') {
      loadCatalog();
      loadPending();
    } else {
      loadPending();
      loadPurchases();
    }
  }, loadAll);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.kind === 'error' ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [notice]);

  async function confirm(row: PendingRow) {
    try {
      await api.confirm(row);
      setNotice({ kind: 'ok', text: `${row.productName} · ${formatQty(row.quantity)} ${row.unit} pasó a completados` });
    } catch (err) {
      fail(err);
    } finally {
      // Siempre recargar: ante un conflicto, el dueño debe ver la lista real antes de volver a marcar.
      await Promise.all([loadPending(), loadPurchases()]);
    }
  }

  async function restore(p: Purchase) {
    try {
      const r = await api.restore(p.id);
      setNotice({
        kind: 'ok',
        text: r.alreadyRestored ? 'Esa compra ya estaba restaurada.' : `${p.productName} volvió a pendientes`,
      });
    } catch (err) {
      fail(err);
    } finally {
      await Promise.all([loadPending(), loadPurchases()]);
    }
  }

  async function saveProduct(id: string | null, input: ProductInput): Promise<boolean> {
    try {
      if (id) {
        const r = await api.updateProduct(id, input);
        setNotice({
          kind: 'ok',
          text: r.movedPending > 0 ? `${r.product.name}: pendientes movidos a su lugar de compra` : 'Producto guardado',
        });
      } else {
        await api.addProduct(input);
        setNotice({ kind: 'ok', text: 'Producto agregado' });
      }
      await Promise.all([loadCatalog(), loadPending()]);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  async function saveSupplier(id: string | null, input: { name: string; phone: string }): Promise<boolean> {
    try {
      if (id) await api.updateSupplier(id, input);
      else await api.addSupplier(input);
      setNotice({ kind: 'ok', text: id ? 'Lugar de compra guardado' : 'Lugar de compra agregado' });
      await Promise.all([loadCatalog(), loadPending()]);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  async function deleteSupplier(s: Supplier): Promise<void> {
    try {
      const r = await api.deleteSupplier(s.id);
      setNotice({
        kind: 'ok',
        text: r.movedPending > 0 ? `${s.name} eliminado. Sus pendientes pasaron a Por asignar` : `${s.name} eliminado`,
      });
      await Promise.all([loadCatalog(), loadPending()]);
    } catch (err) {
      fail(err);
    }
  }

  async function deleteProduct(p: Product): Promise<void> {
    try {
      await api.deleteProduct(p.id);
      setNotice({ kind: 'ok', text: `${p.name} eliminado` });
      await loadCatalog();
    } catch (err) {
      fail(err);
    }
  }

  const pendingCount = pending
    ? pending.urgent.length + pending.unassigned.length + pending.suppliers.reduce((n, s) => n + s.rows.length, 0)
    : 0;
  const urgentCount = pending
    ? pending.urgent.length + pending.unassigned.filter((r) => r.urgent).length
    : 0;

  const tabs: { id: Tab; label: string; badge?: number; alert?: number }[] = [
    { id: 'pendientes', label: 'Pendientes', badge: pendingCount, alert: urgentCount },
    { id: 'completados', label: 'Completados' },
    { id: 'catalogo', label: 'Catálogo' },
  ];

  return (
    <div className="owner">
      <header className="topbar">
        <div className="topbar__area">
          <span className="topbar__label">Panel de compras</span>
          <strong className="topbar__name">Dueño</strong>
        </div>
        <div className="topbar__right">
          <span className={`conn ${online ? 'conn--on' : 'conn--off'}`}>{online ? 'En línea' : 'Sin conexión'}</span>
          <button className="btn btn--ghost" onClick={onLogout}>
            Salir
          </button>
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Secciones">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? 'tab--on' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.badge ? <span className="tab__badge">{t.badge}</span> : null}
            {t.alert ? <span className="tab__badge tab__badge--urgent">{t.alert} urgente{t.alert > 1 ? 's' : ''}</span> : null}
          </button>
        ))}
      </nav>

      <main className="owner__main">
        {tab === 'pendientes' && (
          <PendingTab
            pending={pending}
            suppliers={catalog.suppliers}
            onConfirm={confirm}
            onAssign={(productId, supplierId) => saveProduct(productId, { supplierId })}
          />
        )}
        {tab === 'completados' && <CompletedTab purchases={purchases} onRestore={restore} />}
        {tab === 'catalogo' && (
          <CatalogTab
            catalog={catalog}
            onSaveProduct={saveProduct}
            onSaveSupplier={saveSupplier}
            onDeleteProduct={deleteProduct}
            onDeleteSupplier={deleteSupplier}
          />
        )}
      </main>

      <div
        className={`toast ${notice ? 'toast--show' : ''} ${notice?.kind === 'error' ? 'toast--error' : ''}`}
        role="status"
        aria-live="polite"
      >
        {notice?.text}
      </div>
    </div>
  );
}
