// En Cloudflare no se usa PGlite (la base es Supabase). wrangler.jsonc lo reemplaza por esto.
export class PGlite {
  constructor() {
    throw new Error('PGlite no está disponible en Cloudflare: configura DATABASE_URL.');
  }
}
