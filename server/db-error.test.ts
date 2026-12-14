import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeDbError } from './db-error.ts';

const url = 'postgresql://postgres.abc:Secreta123@aws-0-us-west-2.pooler.supabase.com:6543/postgres';

test('diagnóstico: nunca muestra la contraseña ni la dirección', () => {
  const err = Object.assign(new Error(`fallo al conectar a ${url} con Secreta123`), { code: 'XX000' });
  const r = describeDbError(err, url);
  assert.ok(!r.detail.includes('Secreta123'));
  assert.ok(!r.detail.includes(url));
});

test('diagnóstico: explica las causas comunes', () => {
  const wrong = Object.assign(new Error('password authentication failed for user "postgres"'), { code: '28P01' });
  assert.match(describeDbError(wrong, url).hint, /contraseña/);
  const tenant = Object.assign(new Error('Tenant or user not found'), { code: 'XX000' });
  assert.match(describeDbError(tenant, url).hint, /Transaction pooler/);
  const timeout = Object.assign(new Error('write CONNECT_TIMEOUT'), { code: 'CONNECT_TIMEOUT' });
  assert.match(describeDbError(timeout, url).hint, /pausado/);
});
