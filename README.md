# Pedidos del restaurante
Lineamientos para implementar la primera versión con Codex.

## Empezar en GitHub
1. Crea un repositorio en GitHub o abre el que usarás para este proyecto. Si trabajas con una copia local, clónalo y abre esa carpeta en Codex.
2. Descomprime estos tres archivos en la raíz del repositorio. Si ya existe un README, conserva su contenido e incorpora la guía donde corresponda. Guarda los documentos en un commit. Si usas Codex con el repositorio remoto, sube primero ese commit y selecciona el repositorio en Codex.
3. Inicia la tarea con el texto siguiente.

> Implementa la plataforma según Maestro_pedidos_restaurante.md y DESARROLLO.md. Revisa primero el repositorio y reutiliza su estructura. Entrega un flujo funcional de Cocina y Sala al panel del dueño, con persistencia, sincronización en vivo, confirmación y restauración. Ejecuta las pruebas de aceptación y documenta cómo iniciar el proyecto y probarlo desde dos sesiones.

## Qué contiene el paquete
- **Maestro_pedidos_restaurante.md** recoge el flujo del restaurante, los requisitos y el catálogo inicial.
- **DESARROLLO.md** guía la implementación y define los escenarios que permiten aceptar la primera versión.

---

## Estado del proyecto

| Entrega | Contenido | Estado |
|---|---|---|
| v0.1 · Vista del trabajador | Ingreso por área (Cocina / Sala), búsqueda en el catálogo, producto nuevo "Por asignar", cantidad decimal + unidad, Agregar con confirmación del servidor, reintento sin duplicados, lista de últimos pedidos en vivo | ✅ |
| v0.2 · Panel del dueño | Pendientes por proveedor con suma de aportes y detalle por área, Por asignar, checklist con confirmación verificada en el servidor, Últimos completados, No llegó · Restaurar (una sola vez), catálogo editable con teléfono y botón Llamar. Pedidos **urgentes**: Cocina y Sala los marcan y aparecen primero en el panel | ✅ |
| v0.3 · Mejoras de catálogo | **Tienda por defecto** (siempre primera, no se elimina), eliminar lugares y productos con confirmación (botón ✕ rojo), formularios de alta al inicio del Catálogo | ✅ |

## Stack

- **Web:** React 19 + TypeScript + Vite (`web/`), pensada para celular.
- **API:** Node 24 + Express (`server/`). TypeScript se ejecuta directo con Node, sin compilar.
- **Base:** SQLite integrado en Node (`node:sqlite`), archivo en `data/pedidos.db`. Sin servicios externos.
- **Tiempo real:** Server-Sent Events (`/api/events`).

Las cantidades se guardan en milésimas enteras para que sumar aportes no acumule errores de redondeo.

## Cómo iniciar

Requisitos: Node 24 o superior.

```powershell
npm install
copy .env.example .env   # luego cambia los códigos de acceso
npm run dev
```

- Web: http://localhost:5173 — API: http://localhost:3001
- Desde un celular en la misma red Wi‑Fi, abre la dirección "Network" que imprime Vite (ej. `http://192.168.1.20:5173`).
- **Cocina** y **Sala** entran con un toque, sin contraseña. Solo pueden registrar pedidos de su área.
- **Panel de Compras** pide contraseña: `000` (se cambia con `CODIGO_PANEL` en `.env`).
- La base se actualiza sola al arrancar (migraciones versionadas); los pedidos existentes se conservan.
- El catálogo empieza **sin productos**: cada producto se crea la primera vez que Cocina o Sala lo pide, y el Panel de Compras le asigna su lugar de compra (queda recordado). Los lugares de compra se agregan desde **Catálogo** en el Panel de Compras; la app empieza sin ninguno.
- Para empezar de cero: `npm.cmd run limpiar`. Guarda un respaldo en `data/respaldo-<fecha>.db` y borra pedidos, compras y productos; conserva los lugares de compra.

Producción en una sola máquina: `npm run build` y luego `npm start` (la API entrega la web compilada en http://localhost:3001).

## Pruebas

```powershell
npm test          # pruebas de la API (node:test)
npm run typecheck # tipos de web y servidor
```

Las pruebas de la API cubren todos los casos de aceptación de `DESARROLLO.md` (`server/owner.test.ts`).

### Prueba manual con dos sesiones

Cada navegador guarda una sola sesión por dirección, así que usa dos ventanas distintas:

1. Ventana normal en http://localhost:5173 → **Panel de Compras** (`000`).
2. Ventana privada (o el celular) → **Cocina** o **Sala**.
3. Agrega pedidos desde Cocina/Sala: aparecen en Pendientes del dueño sin recargar.

Para una segunda instancia con su propia base (sin tocar tus datos):

```powershell
$env:WEB_PORT=5174; $env:API_PORT=3002; $env:DATABASE_PATH="data/prueba.db"; npm.cmd run dev:segunda
```

> En Windows, si PowerShell bloquea `npm` ("la ejecución de scripts está deshabilitada"), usa `npm.cmd`.
