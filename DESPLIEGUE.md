# Publicar la app en internet (Vercel + Supabase)

Al terminar, la app tendrá una dirección como `https://lista-de-compras.vercel.app`
que funciona con el Wi‑Fi del restaurante o con los datos del celular.

- **Supabase** guarda los datos (pedidos, catálogo, historial) y manda los avisos en vivo.
- **Vercel** publica la web y el servidor.

Las tablas se crean solas la primera vez que se abre la app. Tú solo creas las cuentas
y copias tres valores de Supabase a Vercel.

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

## 2. Vercel: la publicación

1. Entra a https://vercel.com con tu cuenta de GitHub.
2. **Add New… → Project** → busca **Lista-de-compras** → **Import**.
3. **Framework Preset:** déjalo en **Other**. No cambies los comandos: los toma de `vercel.json`.
4. Abre **Environment Variables** y agrega:

   | Nombre | Valor |
   |---|---|
   | `DATABASE_URL` | la dirección del paso 1.3 |
   | `SUPABASE_URL` | la Project URL |
   | `SUPABASE_ANON_KEY` | la clave anon / publishable |
   | `CODIGO_PANEL` | `000` |

5. Pulsa **Deploy** y espera 1-2 minutos. Vercel te da la dirección de la app.

Cada vez que se fusiona un PR en `main`, Vercel vuelve a publicar solo.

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

- **La app dice "El servidor no pudo conectarse a la base de datos":** revisa `DATABASE_URL`
  en Vercel (contraseña correcta, puerto `6543`). Tras cambiar una variable, en Vercel ve a
  **Deployments → … → Redeploy**.
- **Los pedidos no aparecen solos en el Panel:** revisa `SUPABASE_URL` y `SUPABASE_ANON_KEY`.
  Mientras tanto, la app se pone al día al volver a abrirla y cada minuto.
- **Supabase pausó el proyecto:** en el plan gratis ocurre tras 7 días sin uso. Entra a
  supabase.com y pulsa **Restore project**. Con uso diario no pasa.
