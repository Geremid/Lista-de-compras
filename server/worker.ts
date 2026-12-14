/**
 * Servidor en Cloudflare Workers. La web la entrega Cloudflare directamente
 * (carpeta dist); este Worker solo atiende /api/* con la misma app de Express.
 *
 * Workers no permite usar una conexión de red creada en una petición desde otra,
 * así que cada petición abre su conexión a Supabase y la cierra al terminar.
 * AsyncLocalStorage hace que la app use la conexión de la petición en curso.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { httpServerHandler } from 'cloudflare:node';
import postgres from 'postgres';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';
import { describeDbError } from './db-error.ts';
import { migrate, scopedDb, wrapPostgres, type Db } from './db.ts';

interface Env {
  /** Opcional: Hyperdrive acelera la conexión a Supabase (ver DESPLIEGUE.md). */
  HYPERDRIVE?: { connectionString: string };
}
interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}

const current = new AsyncLocalStorage<Db>();
const config = readConfig();
const { app } = createApp(
  scopedDb(() => {
    const db = current.getStore();
    if (!db) throw new Error('Consulta fuera de una petición.');
    return db;
  }),
  config,
);
app.listen(3000); // el puerto solo identifica a la app dentro del Worker
const express = httpServerHandler({ port: 3000 });

// Se comprueba una vez por instancia. Si dos peticiones llegan a la vez, las dos
// migran: el candado de migrate() hace que la segunda no repita nada.
let migrated = false;

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = env.HYPERDRIVE?.connectionString ?? config.databaseUrl;
    if (!url) return json(503, 'Falta DATABASE_URL en la configuración del Worker.');

    let sql: ReturnType<typeof postgres> | undefined;
    try {
      sql = postgres(url, {
        prepare: Boolean(env.HYPERDRIVE), // el pooler de Supabase no admite sentencias preparadas
        max: 1,
        fetch_types: false,
        connect_timeout: 10,
        onnotice: () => {},
      });
      const db = wrapPostgres(sql);
      return await current.run(db, async () => {
        // Una vez por instancia: crea o actualiza las tablas si hace falta.
        if (!migrated) {
          await migrate(db);
          migrated = true;
        }
        return express.fetch!(request as never, env as never, ctx as never) as Promise<Response>;
      });
    } catch (err) {
      const problem = describeDbError(err, url);
      console.error('Base de datos:', problem.code, problem.detail);
      return Response.json(
        { error: 'El servidor no pudo conectarse a la base de datos.', ...problem },
        { status: 503 },
      );
    } finally {
      if (sql) ctx.waitUntil(sql.end({ timeout: 5 }));
    }
  },
};

function json(status: number, error: string) {
  return new Response(JSON.stringify({ error }), { status, headers: { 'content-type': 'application/json' } });
}
