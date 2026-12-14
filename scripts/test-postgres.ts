/**
 * Corre las pruebas con el conector de Postgres que se usa en internet (Supabase),
 * contra un PGlite servido por la red como si fuera un Postgres real.
 * Uso: npm run test:postgres
 */
import { spawn } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const pg = await PGlite.create();
// PGlite atiende una sesión a la vez: una sola conexión para que las transacciones no se mezclen.
const server = new PGLiteSocketServer({ db: pg, port: 0, maxConnections: 1 });
await server.start();
const url = `postgres://postgres:postgres@${server.getServerConn()}/postgres`;
console.log(`Postgres de prueba en ${server.getServerConn()}`);

// Asíncrono: este mismo proceso tiene que seguir atendiendo la base mientras corren las pruebas.
const child = spawn(
  process.execPath,
  ['--test', '--test-concurrency=1', 'server/app.test.ts', 'server/owner.test.ts'],
  { stdio: 'inherit', env: { ...process.env, TEST_DATABASE_URL: url, PG_MAX: '1' } },
);
const status = await new Promise<number | null>((resolve) => child.on('exit', resolve));

await server.stop();
await pg.close();
process.exit(status ?? 1);
