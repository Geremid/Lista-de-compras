import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { openDb, seed } from './db.ts';

let server: Server;
let base: string;
const db = openDb(':memory:');

before(async () => {
  const { app } = createApp(db, { accessCodes: { cocina: 'c-123', sala: 's-456', dueno: 'd-789' } });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function api(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await fetch(base + path, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function login(area: 'cocina' | 'sala', code: string) {
  const { status, body } = await api('/api/session', { body: { area, code } });
  assert.equal(status, 201);
  return body.token as string;
}

describe('sesión por área', () => {
  test('rechaza un código incorrecto', async () => {
    const { status } = await api('/api/session', { body: { area: 'cocina', code: 's-456' } });
    assert.equal(status, 401);
  });

  test('exige sesión para leer el catálogo', async () => {
    assert.equal((await api('/api/catalog')).status, 401);
  });
});

describe('catálogo inicial', () => {
  test('carga los 5 productos con su proveedor y es repetible', async () => {
    seed(db); // segunda carga: no duplica
    const token = await login('cocina', 'c-123');
    const { body } = await api('/api/catalog', { token });
    const bySupplier = (name: string) =>
      body.products.filter((p: any) => p.supplierName === name).map((p: any) => p.name).sort();
    assert.deepEqual(bySupplier('Señora Tomasa'), ['Holantao', 'Wantan']);
    assert.deepEqual(bySupplier('Mudito'), ['Aceituna', 'Chifle', 'Jamón']);
    assert.ok(body.units.includes('kg'));
  });
});

describe('agregar aportes', () => {
  test('Cocina agrega holantao: queda pendiente, con su área y proveedor', async () => {
    const token = await login('cocina', 'c-123');
    const { status, body } = await api('/api/contributions', {
      token,
      body: { id: randomUUID(), productId: 'prod-holantao', quantity: '1,5', unit: 'kg', area: 'sala' },
    });
    assert.equal(status, 201);
    assert.equal(body.contribution.area, 'cocina', 'el área sale de la sesión, no del cuerpo');
    assert.equal(body.contribution.quantity, 1.5);
    assert.equal(body.contribution.supplierName, 'Señora Tomasa');
    assert.equal(body.contribution.status, 'pending');
  });

  test('un reintento con el mismo id guarda un único aporte', async () => {
    const token = await login('sala', 's-456');
    const payload = { id: randomUUID(), productId: 'prod-aceituna', quantity: 2, unit: 'bolsa' };
    const first = await api('/api/contributions', { token, body: payload });
    const retry = await api('/api/contributions', { token, body: payload });
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.duplicate, true);
    const n = db.prepare('SELECT COUNT(*) AS n FROM contributions WHERE id = ?').get(payload.id) as { n: number };
    assert.equal(n.n, 1);
  });

  test('el mismo id con otros datos es un conflicto', async () => {
    const token = await login('sala', 's-456');
    const id = randomUUID();
    await api('/api/contributions', { token, body: { id, productId: 'prod-jamon', quantity: 1, unit: 'kg' } });
    const { status } = await api('/api/contributions', {
      token,
      body: { id, productId: 'prod-jamon', quantity: 3, unit: 'kg' },
    });
    assert.equal(status, 409);
  });

  test('producto nuevo queda sin proveedor y no se duplica por tildes o mayúsculas', async () => {
    const token = await login('cocina', 'c-123');
    const a = await api('/api/contributions', {
      token,
      body: { id: randomUUID(), productName: '  limón ', quantity: 2, unit: 'kg' },
    });
    const b = await api('/api/contributions', {
      token,
      body: { id: randomUUID(), productName: 'LIMON', quantity: 1, unit: 'kg' },
    });
    assert.equal(a.status, 201);
    assert.equal(a.body.contribution.productName, 'Limón');
    assert.equal(a.body.contribution.supplierId, null);
    assert.equal(b.body.contribution.productId, a.body.contribution.productId);
  });

  test('valida cantidad, unidad e id', async () => {
    const token = await login('cocina', 'c-123');
    const ok = { id: randomUUID(), productId: 'prod-wantan', quantity: 1, unit: 'paquete' };
    for (const bad of [
      { ...ok, quantity: 0 },
      { ...ok, quantity: -2 },
      { ...ok, quantity: 'dos' },
      { ...ok, unit: 'Kg ' },
      { ...ok, id: 'no-es-uuid' },
      { ...ok, productId: 'prod-inexistente' },
    ]) {
      assert.equal((await api('/api/contributions', { token, body: bad })).status, 400, JSON.stringify(bad));
    }
  });

  test('cada área solo ve sus propios aportes', async () => {
    const sala = await login('sala', 's-456');
    const { body } = await api('/api/contributions/mine', { token: sala });
    assert.ok(body.contributions.length > 0);
    assert.ok(body.contributions.every((c: any) => c.area === 'sala'));
  });
});
