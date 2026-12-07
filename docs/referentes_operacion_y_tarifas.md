# Referentes: operación y tarifas

Implementado el 6 de diciembre de 2026.

## Regla de precios

Para estudios y paquetes, el precio propio del referente tiene prioridad. Si no existe, se aplica Particular. El cero explícito es válido. Si faltan ambos precios, el concepto se muestra como «Sin tarifa» y no se puede agregar desde los formularios de órdenes y cotizaciones. No se calcula el precio de paquetes sumando componentes.

La regla compartida está en `shared/referrerPricing.mjs`. La utilizan el servidor para generar la lista efectiva y los formularios de cotizaciones y órdenes. El PDF consume esa misma lista efectiva. Abrir un documento guardado no actualiza sus precios; cambiar explícitamente el referente presenta una comparación antes de aplicar nuevas tarifas. En cotizaciones se conservan los descuentos por concepto, limitados al nuevo precio base.

La aceptación de cotizaciones conserva la operación existente de registrar sus precios negociados para el referente. Ahora actualiza estado, conceptos, auditoría y versión dentro de una transacción y no vuelve a aplicar precios al aceptar de nuevo una cotización ya aceptada.

## Interfaz

Se utiliza `SectionHero` y `lab-experience` en directorio, menús, tarjetas móviles, formularios, editor de tarifas, PDF, ayuda y confirmaciones. Incluye temas claro y oscuro, navegación por teclado y ventanas ajustadas a móviles de 320 px.

El directorio busca nombres, especialidad, correo, contacto y teléfonos, también sin espacios. Filtra Médico, Institución y Particular; pagina en 25, 50 o 100 registros. Las tarifas se cargan al abrir su ventana y su fallo no impide consultar el directorio. El editor y los formularios conservan sus datos tras errores; cerrar cambios pendientes requiere confirmación.

Los datos de contacto se guardan sin enviar precios. Las acciones consultan permisos del servidor. Particular no se elimina ni cambia de identidad. Referentes vinculados con órdenes o cotizaciones no pueden eliminarse.

## API

- `GET /api/referrers`: conserva `{data,page}`; admite `search`, `entity_type`, `page` y `pageSize`. Ordena Particular primero, después fecha de creación e ID para desempate.
- `GET /api/referrers/access`: devuelve `read`, `create`, `update`, `delete` y `newQuote` usando los permisos existentes.
- `GET /api/referrers/:id/prices`: devuelve `{referrer,items}` con `type`, `id`, `name`, `clave` cuando aplica, `ownPrice`, `particularPrice`, `price` y `source` (`own`, `particular`, `missing`). Consulta catálogo y tarifas en una sola instantánea del laboratorio activo.
- `PUT /api/referrers/:id/prices/:type/:itemId`: cuerpo `{price,expectedPrice}`; `type` es `study` o `package`. `price:null` retira la tarifa propia. `expectedPrice:null` indica ausencia previa. Precio nuevo finito, no negativo, con hasta dos decimales.
- `DELETE` sobre la misma ruta: cuerpo `{expectedPrice}`; equivalente a retirar la tarifa.
- Una diferencia con el precio leído produce `409 PRICE_CONFLICT`. La actualización bloquea la fila, modifica únicamente el concepto y registra valores anterior/nuevo y actor en la auditoría del mismo laboratorio, dentro de la transacción.

Estudios, Paquetes y Referentes usan cambios por concepto. Las escrituras antiguas de listas completas se conservan para compatibilidad de clientes anteriores; conviene recargar las pestañas abiertas al publicar. No se agregan tablas ni se modifican tarifas existentes durante el despliegue.

## Validación

- 13 pruebas de servidor con PostgreSQL desechable: herencia, cero, concurrencia, rollback, auditoría, contactos, búsqueda, permisos, aislamiento de laboratorios, protección de Particular, vínculos históricos y aceptación de cotizaciones.
- 46 pruebas de frontend únicas entre los conjuntos ejecutados: regla compartida, formularios, conflicto de tarifas, conservación de importes guardados, cotizaciones, órdenes, directorio completo y regresiones de Estudios.
- ESLint de archivos modificados, comprobación de sintaxis Node y compilación Vite.
- Navegador con datos sintéticos: escritorio, claro/oscuro, 390 y 320 px, paginación, cambios pendientes, precios, herencia, paquete de cero, PDF, ayuda, eliminación protegida, errores y solo lectura; sin errores JavaScript ni desbordamiento horizontal.
- PDF sintético extraído con `pdftotext`: comprobados importes heredados, cero propio, moneda, origen y conceptos sin tarifa.
- Inspección real de solo lectura: esquema compatible; 465 conceptos y 233 sin tarifa en Particular al momento de la revisión. No se asignaron precios nuevos durante esa inspección.

## Publicación

Estado: publicado el 6 de diciembre de 2026, después de comprobar el reinicio de la API y su estado saludable. Índice y assets públicos cotejados por SHA-256 con la compilación verificada.

Publicar servidor antes del frontend, conservar respaldo de `dist` y de las rutas anteriores, reiniciar `labg40-api`, verificar `/api/health` y publicar el índice frontend atómicamente conservando los assets previos. Sin migraciones ni cambios masivos de datos. Tras publicar, verificar los hashes del índice y assets servidos y las respuestas de autenticación de las nuevas rutas.

## Revisión de continuidad visual

Se cotejó Referentes con los componentes y estilos de Dashboard, Pacientes y Estudios. Se ajustaron la descripción del encabezado, las tarjetas móviles (superficie, borde lateral, iconos y espaciado), los colores de tipo para que coincidan entre escritorio y móvil y el estado vacío. La advertencia de eliminación conserva su color destructivo, con texto claro en modo oscuro. El contador del directorio utiliza el tono adaptable a ambos temas.

La comprobación de navegador incluye encabezado, tabla, tarjetas, formularios, menús, ayuda, PDF, tarifas, confirmaciones, errores y estados vacíos, en escritorio y en móviles de 390 y 320 px. Se verifican también límites de las ventanas, ausencia de desbordamiento horizontal y colores de contador y advertencias.
