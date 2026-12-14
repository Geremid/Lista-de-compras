import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { openDb, type Db } from './db.ts';
import { addExampleProducts, openTestDb, resetDb } from './test-fixtures.ts';

let server: Server;
let base: string;
let db: Db;

before(async () => {
  db = await openTestDb();
  await resetDb(db);
  await addExampleProducts(db);
  const { app } = createApp(db, { ownerCode: '000' });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.close();
  await db.close();
});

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

async function login(area: 'cocina' | 'sala') {
  const { status, body } = await api('/api/session', { body: { role: area } });
  assert.equal(status, 201);
  return body.token as string;
}

describe('accesos', () => {
  test('Cocina y Sala entran sin contraseña', async () => {
    for (const role of ['cocina', 'sala']) {
      const { status, body } = await api('/api/session', { body: { role } });
      assert.equal(status, 201);
      assert.equal(body.role, role);
    }
  });

  test('el Panel de Compras exige su contraseña', async () => {
    assert.equal((await api('/api/session', { body: { role: 'dueno' } })).status, 401);
    assert.equal((await api('/api/session', { body: { role: 'dueno', code: '0000' } })).status, 401);
    const ok = await api('/api/session', { body: { role: 'dueno', code: '000' } });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.role, 'dueno');
  });

  test('rechaza un acceso inexistente', async () => {
    assert.equal((await api('/api/session', { body: { role: 'admin' } })).status, 400);
  });

  test('exige sesión para leer el catálogo', async () => {
    assert.equal((await api('/api/catalog')).status, 401);
  });
});

describe('catálogo inicial', () => {
  test('una base nueva empieza sin productos y solo con la Tienda por defecto', async () => {
    const fresh = await openDb();
    assert.deepEqual(await fresh.all('SELECT id, name FROM suppliers'), [{ id: 'sup-default', name: 'Tienda por defecto' }]);
    assert.deepEqual(await fresh.get('SELECT COUNT(*)::int AS n FROM products'), { n: 0 });
    await fresh.close();
  });

  test('las unidades llegan con el catálogo', async () => {
    const token = await login('cocina');
    const { body } = await api('/api/catalog', { token });
    assert.ok(body.units.includes('kg'));
  });
});

describe('agregar aportes', () => {
  test('Cocina agrega holantao: queda pendiente, con su área y proveedor', async () => {
    const token = await login('cocina');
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
    const token = await login('sala');
    const payload = { id: randomUUID(), productId: 'prod-aceituna', quantity: 2, unit: 'bolsa' };
    const first = await api('/api/contributions', { token, body: payload });
    const retry = await api('/api/contributions', { token, body: payload });
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.duplicate, true);
    const n = await db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM contributions WHERE id = $1', [payload.id]);
    assert.equal(n!.n, 1);
  });

  test('dos reintentos simultáneos del mismo envío guardan uno solo', async () => {
    const token = await login('cocina');
    const payload = { id: randomUUID(), productName: 'Pimienta', quantity: 1, unit: 'bolsa' };
    const results = await Promise.all([1, 2, 3].map(() => api('/api/contributions', { token, body: payload })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    const n = await db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM contributions WHERE id = $1', [payload.id]);
    assert.equal(n!.n, 1);
  });

  test('el mismo id con otros datos es un conflicto', async () => {
    const token = await login('sala');
    const id = randomUUID();
    await api('/api/contributions', { token, body: { id, productId: 'prod-jamon', quantity: 1, unit: 'kg' } });
    const { status } = await api('/api/contributions', {
      token,
      body: { id, productId: 'prod-jamon', quantity: 3, unit: 'kg' },
    });
    assert.equal(status, 409);
  });

  test('producto nuevo queda sin proveedor y no se duplica por tildes o mayúsculas', async () => {
    const token = await login('cocina');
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
    const token = await login('cocina');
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
    const sala = await login('sala');
    const { body } = await api('/api/contributions/mine', { token: sala });
    assert.ok(body.contributions.length > 0);
    assert.ok(body.contributions.every((c: any) => c.area === 'sala'));
  });
});
