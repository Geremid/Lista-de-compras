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
| v0.2 · Panel del dueño | Pendientes por proveedor con suma de aportes, confirmación, Últimos completados, restauración, catálogo editable | Pendiente |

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
- Códigos de desarrollo si no hay `.env`: Cocina `1111`, Sala `2222`.
- El catálogo inicial (Señora Tomasa y Mudito) se carga solo al arrancar; `npm run seed` lo repite sin duplicar.

Producción en una sola máquina: `npm run build` y luego `npm start` (la API entrega la web compilada en http://localhost:3001). Con `NODE_ENV=production` los códigos son obligatorios.

## Pruebas

```powershell
npm test          # pruebas de la API (node:test)
npm run typecheck # tipos de web y servidor
```

Prueba manual con dos sesiones: abre una ventana normal como **Cocina** y otra privada como **Sala**; cada una ve solo sus pedidos y el área queda fija en la barra superior.
