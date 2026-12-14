/**
 * Arma la carpeta .vercel/output (Build Output API de Vercel):
 * - static/: la web compilada por Vite.
 * - functions/api.func/: el servidor en un solo archivo, que atiende todo /api/*.
 * Vercel lo ejecuta con: npm run build:vercel (ver vercel.json).
 */
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const out = '.vercel/output';
rmSync(out, { recursive: true, force: true });

// 1. Web
execSync('npx vite build', { stdio: 'inherit' });
cpSync('dist', `${out}/static`, { recursive: true });

// 2. Servidor: un solo archivo con sus dependencias (express, postgres).
const fn = `${out}/functions/api.func`;
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ['server/vercel.ts'],
  outfile: `${fn}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // PGlite solo se usa en la PC; en Vercel la base es Supabase.
  external: ['@electric-sql/pglite'],
  // Express usa require(): se lo damos dentro del módulo ESM.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});
writeFileSync(
  `${fn}/.vc-config.json`,
  JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 30 }, null, 2),
);

// 3. Rutas: /api/* va a la función; lo demás es la web (con vuelta a index.html).
writeFileSync(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '/api/(.*)', dest: '/api' },
        { handle: 'filesystem' },
        { src: '/(.*)', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);
console.log(`Listo: ${out}`);
