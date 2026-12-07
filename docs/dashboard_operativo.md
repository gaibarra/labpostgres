# Dashboard operativo — 6 de diciembre de 2026

El dashboard prioriza órdenes abiertas, permite buscar por folio/paciente y conserva los totales del catálogo en una sección secundaria. No necesita migraciones ni modifica registros clínicos.

## Definiciones

- **Hoy:** intervalo desde medianoche hasta la siguiente medianoche en `regional_settings.timeZone`. Si no existe configuración, usa `America/Hermosillo`. Una zona inválida genera error; no se sustituye silenciosamente.
- **Periodo:** 7, 30 o 90 días naturales incluyendo hoy. Todos los conteos operativos y la tendencia usan `order_date`, con inicio inclusivo y fin exclusivo. La API permite entre 1 y 366 días.
- **Pendientes / en proceso / concluidas / por entregar:** estados `Pendiente`, `Procesando`, `Concluida` y `Reportada`, respectivamente. Incluyen órdenes antiguas fuera del periodo; excluyen fechas posteriores al día actual.
- **Por atender:** las diez órdenes abiertas más antiguas, con paciente, estado y antigüedad desde la fecha de orden. No indica incumplimientos ni urgencias: esos conceptos requieren fechas comprometidas y prioridades registradas.
- **Actividad:** incluye todos los estados, también cancelaciones. La gráfica agrega todas las órdenes y rellena con cero los días realmente vacíos.
- **Porcentaje reportado o entregado:** órdenes del periodo actualmente en `Reportada` o `Entregada` divididas entre todas las órdenes del periodo, incluidas canceladas. Sin órdenes muestra `—`.
- **Más solicitados:** apariciones en órdenes no canceladas, separadas por tipo e identificador. Reconoce nombres guardados como `nombre` o `name`. No desglosa los estudios incluidos en paquetes ni interpreta cantidades como nuevas solicitudes.

## Finanzas

Los importes se solicitan en un endpoint separado, protegido por `finance.read`; las estadísticas operativas y las listas del dashboard no incluyen precios ni resultados.

- **Importe de órdenes:** suma de `total_price` de órdenes no canceladas fechadas dentro del periodo. No representa dinero cobrado ni facturación fiscal.
- **Cobros:** anticipos (`work_orders.anticipo`) más pagos adicionales (`payments.amount`). Se conserva el modelo contable existente, que registra ambos por separado. Los anticipos se atribuyen a `order_date` porque no hay fecha histórica específica de cobro; los pagos adicionales se atribuyen a `payment_date`.
- **Saldo pendiente:** suma de saldos positivos de órdenes no canceladas hasta el final del día actual, descontando anticipo y pagos registrados hasta ese mismo límite. No compensa sobrepagos de una orden con deudas de otra.
- Se excluyen órdenes canceladas de los tres conceptos. Los reembolsos y sus movimientos no están modelados en este dashboard.
- Moneda: la configurada por el laboratorio; por defecto MXN.

Se retiraron el promedio basado en `updated_at` y el rótulo «Tasa Conversión». Medir tiempos de recepción, validación y entrega requiere registrar primero eventos específicos; no se reconstruyen esos eventos a partir de modificaciones genéricas.

## Interfaces y navegación

- `GET /api/work-orders/dashboard-access`: contexto no sensible y permisos efectivos para el usuario autenticado, incluidos roles personalizados.
- `GET /api/work-orders/stats?days=30`: contexto, métricas operativas, serie diaria, distribución de estados y solicitudes más frecuentes. Requiere `work_orders.read`.
- `GET /api/work-orders/dashboard-finance?days=30`: métricas financieras. Requiere `finance.read`.
- `GET /api/work-orders/attention?limit=10` y `/recent?limit=5`: listas acotadas con campos explícitos y nombre del paciente. Requieren `work_orders.read`.
- Se conserva `/status-summary?days=30` para compatibilidad; el nuevo dashboard recibe ese resumen dentro de `/stats`.
- El listado `/work-orders` acepta `status`, `from`, `until` y `attention=1`, además de búsqueda y paginación. Las fechas son ISO con hora; `until` es exclusivo. La navegación conserva filtros al cambiar de página y permite quitarlos.
- Los accesos a una orden buscan su UUID además de resaltarla, evitando depender de que esté cargada en la primera página.
- `action=new` abre el formulario de órdenes o pacientes y se elimina de la URL después de consumirlo.

El cliente consulta solamente los bloques permitidos. La caché distingue usuario y tenant. Actualiza permisos, actividad, órdenes y finanzas cada minuto, y conteos cada cinco minutos; el botón Actualizar solicita todos los conjuntos. Cada sección maneja sus errores y reintentos sin transformar fallos en ceros ni ocultar otros bloques.

## Validación y publicación

Pruebas del frontend: `./node_modules/.bin/vitest run`. Lint: `npm run lint`. Compilación: `npm run build`.

Las pruebas SQL de `server/tests/dashboard.test.js` requieren `DASHBOARD_TEST_PGHOST` apuntando a un clúster desechable bajo `/tmp/labg40-dashboard-pg.*`, con puerto `DASHBOARD_TEST_PGPORT` (por defecto 55468). Sin esa variable solo se ejecutan las pruebas unitarias; nunca usar la base de Hematos para estas pruebas.

Publicar backend y frontend como una misma versión: el contrato de `/stats` dejó de exponer `revenueToday`, `revenueWeek`, `conversionRate` y `avgDeliveryTimeHours`. El frontend antiguo no debe mantenerse con ese contrato nuevo. No hay migraciones pendientes por este cambio.
