# Guía de implementación y aceptación

## Pantallas
| Acceso | Contenido y acción principal |
|---|---|
| Cocina / Sala | Formulario móvil con área visible, búsqueda de producto, cantidad, unidad y botón Agregar. Mostrar confirmación cuando el servidor haya guardado el registro. Mantener los datos al fallar el envío para poder reintentar. |
| Dueño · Pendientes | Bloques por proveedor, más Por asignar. Cada fila tiene casilla, producto, cantidad y unidad. Mostrar el detalle por área bajo demanda. Con teléfono configurado, Llamar abre el marcador. |
| Dueño · Últimos completados | Orden descendente por hora de confirmación, con proveedor, producto, unidad, cantidad y acción de restaurar. Tras restaurar, mostrar Restaurado y la hora de la acción. |
| Dueño · Catálogo | Alta y edición de productos y proveedores, asignación de lugar habitual, unidad sugerida y teléfono opcional. |

## Datos y consistencia
Reutilizar el stack existente. Para un repositorio vacío se sugiere una web con React y TypeScript y un servicio PostgreSQL con autenticación y suscripciones en tiempo real, como Supabase. El siguiente diseño es una referencia de implementación.

- **Proveedor y producto.** Identificadores estables, asociación habitual editable y unidad sugerida opcional. Incluir una carga inicial repetible para los dos proveedores y sus cinco productos.
- **Aporte.** Guardar área, producto, unidad, cantidad decimal positiva, proveedor asignado, hora del servidor e identificador único del envío. Un reintento reutiliza el mismo identificador. Un nuevo pedido intencional recibe otro.
- **Confirmación.** La pantalla envía los identificadores de los aportes visibles al marcar la casilla. En una transacción, comprobar que todos siguen pendientes y que cantidades y agrupación coinciden con lo mostrado. Guardar la compra con su detalle y pasar esos aportes a completados. Ante conflicto, actualizar la vista antes de permitir confirmar. Una entrada posterior conserva su estado pendiente.
- **Restauración.** En una transacción marcar la compra como restaurada y generar aportes pendientes enlazados al detalle original. Aplicar unicidad sobre el detalle de origen para que un doble toque no duplique cantidades. Conservar el historial aunque el producto cambie de proveedor después.
- **Sincronización.** Cargar la lista al abrir, recibir cambios confirmados del servidor y reconciliar con la base al recuperar la conexión. Refrescar también el historial y distinguir los envíos fallidos.
- **Accesos.** Las entradas de Cocina y Sala registran aportes para su área. Reservar confirmación, restauración y edición del catálogo al dueño mediante permisos verificados por el servidor. Configurar credenciales mediante variables de entorno.

## Pruebas de aceptación
Usar al menos dos sesiones abiertas, una de trabajador y otra de dueño.

| Caso | Resultado esperado |
|---|---|
| Cocina agrega holantao y Sala agrega aceituna | Sin recargar el panel, aparecen bajo Señora Tomasa y Mudito respectivamente. |
| Cocina pide 2 kg de limón y Sala 1 kg con el mismo proveedor | Una fila de 3 kg con detalle de ambas áreas. Un aporte en unidades se mantiene separado. |
| El dueño marca los 3 kg y después Sala agrega 1 kg | En el historial quedan los 3 kg. En pendientes aparece una fila nueva de 1 kg. |
| El proveedor no confirma y cambia el día | La fila sigue íntegra y disponible para la siguiente llamada. |
| El dueño restaura los 3 kg mientras queda 1 kg abierto | Pendientes muestra 4 kg. El historial identifica la restauración. Repetir la acción no cambia el total. |
| Entra un aporte mientras el dueño confirma la fila que tenía abierta | Solo se completan los aportes vistos y confirmados. El nuevo permanece pendiente. |
| Se pierde la respuesta del servidor y se reintenta Agregar | Se guarda un único aporte. Al reconectar, el panel coincide con la base. |
| Se anota un producto nuevo sin proveedor | Aparece en Por asignar. Al asignarlo se mueve una sola vez y los siguientes pedidos recuerdan el lugar. |
| Se intenta completar una compra desde un acceso de área | El servidor rechaza el cambio. La lista conserva sus cantidades. |
