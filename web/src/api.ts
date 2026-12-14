export type Area = 'cocina' | 'sala';
export type Role = Area | 'dueno';

export interface Product {
  id: string;
  name: string;
  supplierId: string | null;
  supplierName: string | null;
  defaultUnit: string | null;
}

export interface Contribution {
  id: string;
  area: Area;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  supplierId: string | null;
  supplierName: string | null;
  status: 'pending' | 'completed';
  restored: boolean;
  urgent: boolean;
  createdAt: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string | null;
}

export interface PendingItem {
  id: string;
  area: Area;
  quantity: number;
  createdAt: string;
  restored: boolean;
  urgent: boolean;
}

/** Fila del checklist: aportes pendientes con el mismo producto, unidad y proveedor. */
export interface PendingRow {
  key: string;
  productId: string;
  productName: string;
  unit: string;
  supplierId: string | null;
  supplierName: string | null;
  supplierPhone: string | null;
  quantity: number;
  /** Al menos un aporte de la fila es urgente. */
  urgent: boolean;
  items: PendingItem[];
}

export interface PendingList {
  /** Filas urgentes con lugar asignado: se muestran primero. */
  urgent: PendingRow[];
  unassigned: PendingRow[];
  suppliers: (Supplier & { rows: PendingRow[] })[];
}

export interface Purchase {
  id: string;
  productId: string;
  productName: string;
  supplierId: string | null;
  supplierName: string | null;
  unit: string;
  quantity: number;
  confirmedAt: string;
  restoredAt: string | null;
  items: { id: string; area: Area; quantity: number }[];
}

export interface ProductInput {
  name?: string;
  supplierId?: string | null;
  defaultUnit?: string | null;
}

export interface NewContribution {
  id: string;
  productId?: string;
  productName?: string;
  quantity: string;
  unit: string;
  urgent: boolean;
}

/** El servidor respondió con un error: no tiene sentido reintentar igual. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** No hubo respuesta (sin red, servidor caído): conviene reintentar con el mismo id. */
export class NetworkError extends Error {}

const TOKEN_KEY = 'pedidos.token';
export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
};

async function request<T>(path: string, body?: unknown, method?: 'PATCH' | 'DELETE'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'content-type': 'application/json',
        ...(session.token ? { authorization: `Bearer ${session.token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new NetworkError('Sin conexión con el servidor.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status >= 500) throw new NetworkError(data.error ?? 'El servidor no respondió bien.');
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'No se pudo completar.');
  return data as T;
}

/** Lugar de compra fijo del servidor: siempre primero y no se puede eliminar. */
export const DEFAULT_SUPPLIER_ID = 'sup-default';

export const api = {
  login: (role: Role, code: string) => request<{ token: string; role: Role }>('/api/session', { role, code }),
  me: () => request<{ role: Role }>('/api/session'),
  catalog: () => request<{ units: string[]; products: Product[]; suppliers: Supplier[] }>('/api/catalog'),
  myContributions: () => request<{ contributions: Contribution[] }>('/api/contributions/mine'),
  addContribution: (c: NewContribution) =>
    request<{ contribution: Contribution; duplicate: boolean }>('/api/contributions', c),
  // Dueño
  pending: () => request<PendingList>('/api/pending'),
  confirm: (row: PendingRow) =>
    request<{ purchase: Purchase }>('/api/purchases', {
      contributionIds: row.items.map((i) => i.id),
      quantity: row.quantity,
    }),
  purchases: () => request<{ purchases: Purchase[] }>('/api/purchases'),
  restore: (id: string) =>
    request<{ purchase: Purchase; alreadyRestored: boolean }>(`/api/purchases/${encodeURIComponent(id)}/restore`, {}),
  addSupplier: (s: { name: string; phone: string }) => request<{ supplier: Supplier }>('/api/suppliers', s),
  updateSupplier: (id: string, s: { name: string; phone: string }) =>
    request<{ supplier: Supplier }>(`/api/suppliers/${encodeURIComponent(id)}`, s, 'PATCH'),
  addProduct: (p: ProductInput) => request<{ product: Product }>('/api/products', p),
  updateProduct: (id: string, p: ProductInput) =>
    request<{ product: Product; movedPending: number }>(`/api/products/${encodeURIComponent(id)}`, p, 'PATCH'),
  deleteSupplier: (id: string) =>
    request<{ movedPending: number }>(`/api/suppliers/${encodeURIComponent(id)}`, undefined, 'DELETE'),
  deleteProduct: (id: string) => request<{ deleted: true }>(`/api/products/${encodeURIComponent(id)}`, undefined, 'DELETE'),
  config: () => request<{ realtime: unknown }>('/api/config'),
  eventsUrl: () => `/api/events?token=${encodeURIComponent(session.token ?? '')}`,
};

const fmt = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 3 });
export const formatQty = (n: number) => fmt.format(n);

/** Igual que en el servidor: sin tildes ni mayúsculas, para buscar. */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function isValidQuantity(raw: string): boolean {
  if (!/^\s*\d+([.,]\d+)?\s*$/.test(raw)) return false;
  return Number(raw.trim().replace(',', '.')) > 0;
}
