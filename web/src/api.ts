export type Area = 'cocina' | 'sala';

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
  createdAt: string;
}

export interface NewContribution {
  id: string;
  productId?: string;
  productName?: string;
  quantity: string;
  unit: string;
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

async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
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

export const api = {
  login: (area: Area, code: string) => request<{ token: string; role: Area }>('/api/session', { area, code }),
  me: () => request<{ role: Area }>('/api/session'),
  catalog: () => request<{ units: string[]; products: Product[] }>('/api/catalog'),
  myContributions: () => request<{ contributions: Contribution[] }>('/api/contributions/mine'),
  addContribution: (c: NewContribution) =>
    request<{ contribution: Contribution; duplicate: boolean }>('/api/contributions', c),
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
