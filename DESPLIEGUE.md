# Publicar la app en internet (Cloudflare + Supabase)

Al terminar, la app tendrá una dirección como `https://pedidos-restaurante.tu-nombre.workers.dev`
que funciona con el Wi‑Fi del restaurante o con los datos del celular.

- **Supabase** guarda los datos (pedidos, catálogo, historial) y manda los avisos en vivo.
- **Cloudflare Workers** publica la web y el servidor. Su plan gratis permite uso comercial
  (100.000 peticiones al día, de sobra para el restaurante).

Las tablas se crean solas la primera vez que se abre la app. Tú solo creas las cuentas
y copias tres valores de Supabase a Cloudflare.

## 1. Supabase: la base de datos

1. Entra a https://supabase.com y crea una cuenta (puedes usar **Continue with GitHub**).
2. **New project**:
   - **Name:** `pedidos-restaurante`
   - **Database Password:** pulsa **Generate a password** y **guárdala**. La necesitas en el paso 3.
   - **Region:** **South America (São Paulo)**, la más cercana.
   - Pulsa **Create new project** y espera 1-2 minutos.
3. Arriba pulsa **Connect** → pestaña **Connection string** → elige **Transaction pooler**.
   Copia la dirección (termina en `:6543/postgres`) y reemplaza `[YOUR-PASSWORD]` por la
   contraseña del paso 2. Ese es tu **`DATABASE_URL`**.
4. Ve a **Project Settings → API** (o **API Keys**) y copia:
   - **Project URL** (`https://xxxx.supabase.co`) → **`SUPABASE_URL`**
   - La clave **anon / publishable** → **`SUPABASE_ANON_KEY`**. Esta clave es pública; no uses la *service_role* / *secret*.
5. En **Project Settings → Realtime**, si existe la opción de permitir solo canales privados
   (*Private channels only*), déjala **desactivada**. Los avisos de la app usan un canal público
   que solo dice "algo cambió", sin datos.

## 2. Cloudflare: la publicación

1. Entra a https://dash.cloudflare.com y crea una cuenta gratis.
2. En el menú: **Workers & Pages** → **Create** → **Import a repository**.
3. Conecta tu cuenta de **GitHub** y elige el repositorio **Lista-de-compras**.
4. En la configuración:
   - **Project name:** `pedidos-restaurante` (debe ser este nombre, igual que en `wrangler.jsonc`).
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - Pulsa **Create and deploy** y espera 1-2 minutos.
5. Cuando termine, entra al Worker → **Settings** → **Variables and Secrets** → **Add**:

   | Tipo | Nombre | Valor |
   |---|---|---|
   | **Secret** | `DATABASE_URL` | la dirección del paso 1.3 |
   | Text | `SUPABASE_URL` | la Project URL |
   | Text | `SUPABASE_ANON_KEY` | la clave anon / publishable |
   | Text | `CODIGO_PANEL` | `000` |

   Pulsa **Deploy** para guardarlas.
6. La dirección de la app aparece arriba, en **Domains & Routes** (termina en `.workers.dev`).

Cada vez que se fusiona un PR en `main`, Cloudflare vuelve a publicar solo.
Las variables se conservan entre publicaciones.

## 3. Probar

1. Abre la dirección en el celular (con datos móviles, sin Wi‑Fi) y entra como **Cocina**.
2. En otro celular o en la PC entra al **Panel de Compras** (`000`).
3. Agrega un pedido desde Cocina: debe aparecer en el Panel en uno o dos segundos.
   El punto verde **En línea** indica que los avisos en vivo están conectados.

## Llevar tus datos de la PC a Supabase (opcional)

Si quieres subir los lugares y productos que cargaste en tu PC:

1. En tu `.env` pon el mismo `DATABASE_URL` de Supabase.
2. Ejecuta:

   ```powershell
   npm.cmd run importar
   ```

   Copia los datos de la versión anterior (`data/pedidos.db`). Lo que ya existe no se duplica.
3. Quita `DATABASE_URL` del `.env` si quieres que tu PC vuelva a usar su base local.

## Si algo falla

- **La app dice "Falta DATABASE_URL" o "no pudo conectarse a la base de datos":** revisa
  `DATABASE_URL` en **Settings → Variables and Secrets** (contraseña correcta, puerto `6543`).
- **Los pedidos no aparecen solos en el Panel:** revisa `SUPABASE_URL` y `SUPABASE_ANON_KEY`.
  Mientras tanto, la app se pone al día al volver a abrirla y cada minuto.
- **Ver errores:** en el Worker, pestaña **Logs**.
- **Supabase pausó el proyecto:** en el plan gratis ocurre tras 7 días sin uso. Entra a
  supabase.com y pulsa **Restore project**. Con uso diario no pasa.
- **La app se siente lenta:** Cloudflare ofrece **Hyperdrive** (gratis), que mantiene abierta la
  conexión con Supabase. El servidor ya lo admite; activarlo requiere agregar su identificador
  en `wrangler.jsonc`.
