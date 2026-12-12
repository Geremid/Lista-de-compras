# Pedidos de compra del restaurante
## Archivo maestro y PRD · Versión 1.0

### Objetivo
Cocina y Sala registran desde su celular lo que necesitan. El dueño recibe una sola lista organizada por proveedor. Así puede hacer una llamada o una visita con todas las cantidades a la vista y retomar más tarde lo que quedó pendiente.

### Cómo transcurre una compra
1. El trabajador entra por **Cocina** o **Sala**. El área queda visible mientras trabaja. Busca el producto, escribe la cantidad, revisa la unidad y toca **Agregar**. Cada registro llega al dueño en tiempo real.
2. El dueño abre **Pendientes**. Cada proveedor tiene su propio bloque con un checklist. Una fila muestra producto, cantidad total y unidad. Al tocar el total puede consultar cuánto pidió cada área.
3. Cuando el proveedor confirma que traerá el producto, o cuando el dueño lo compra en persona, el dueño marca la casilla. Esa fila pasa a **Últimos completados**. Si el producto está agotado o la compra no se concreta, la fila completa sigue pendiente para otro intento.
4. Si vuelven a pedir ese producto después de marcarlo, aparece una fila nueva, sin marcar. El historial conserva la cantidad de la compra anterior.
5. Si un encargo confirmado finalmente no llega, el dueño abre **Últimos completados** y toca **No llegó · Restaurar**. La cantidad completa vuelve a los pendientes. El historial indica quién restauró el pedido o, si existe una sola cuenta administradora, la fecha y hora de la acción.

### Reglas de la lista
- La lista permanece abierta. La mañana suele concentrar las compras, pero se puede agregar y completar a cualquier hora. Los pendientes continúan al día siguiente.
- Sumar aportes pendientes cuando coincidan producto, unidad y proveedor. Ejemplo: Cocina agrega 2 kg de limón y Sala agrega 1 kg. El dueño ve **Limón · 3 kg**. Los aportes se conservan por separado para consultar su origen.
- Si las unidades difieren, mostrar filas separadas. Las cantidades aceptan decimales positivos.
- El checklist se marca por producto. La confirmación cubre toda la cantidad que el dueño vio al marcar. Si solo hay una parte, el pedido completo sigue pendiente.
- Si llega otro aporte durante la confirmación, debe quedar visible como pendiente. Una compra confirmada conserva el detalle que tenía al cerrarse.
- Al restaurar, conservar el producto, la cantidad, la unidad y el origen por área. Si hay otra solicitud abierta compatible, mostrar la suma y distinguir el aporte restaurado en el detalle. Cada compra completada se puede restaurar una sola vez.

### Catálogo inicial confirmado
| Lugar de compra | Productos |
|---|---|
| Señora Tomasa | Holantao, wantan |
| Mudito | Jamón, chifle, aceituna |

Los teléfonos y las presentaciones de compra quedan a cargo del dueño. Como punto de partida, el trabajador elige la unidad al agregar y el dueño puede guardar una unidad habitual. Si existe un número registrado, el panel ofrece **Llamar**.

### Producto sin proveedor conocido
Propuesta para la primera versión: permitir escribir un producto nuevo desde el mismo formulario. Aparece en **Por asignar** junto con su cantidad y área. El dueño elige el lugar, mueve el pendiente a su bloque y guarda la asociación para futuros pedidos. Un producto sin asignar siempre queda visible.

### Alcance de la primera entrega
Dos entradas por área, un panel de compras, catálogo editable por el dueño, actualizaciones en vivo, checklist e historial restaurable. La confirmación del proveedor cierra el seguimiento habitual. La restauración cubre la excepción de que algo no llegue.
