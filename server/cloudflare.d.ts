// Tipos mínimos del módulo de Cloudflare que usa server/worker.ts.
declare module 'cloudflare:node' {
  export function httpServerHandler(options: { port: number }): {
    fetch?: (request: Request, env: unknown, ctx: unknown) => Response | Promise<Response>;
  };
}
