# Portal de resultados para referentes

Implementación del acceso individual para médicos e instituciones. No utiliza cuentas internas ni la autorización del portal de pacientes.

## Operación

1. Un administrador entra en **Referentes → Acceso a resultados**. Para delegar esta operación, asigna los permisos `referrers.read` y `referrers.manage_portal` al rol correspondiente.
2. Crea una cuenta por persona, con nombre, correo y los referentes explícitamente autorizados. Varios usuarios pueden pertenecer a una institución; una persona puede recibir varios vínculos. El correo del directorio no concede permisos por sí mismo.
3. Activa el portal del laboratorio. Emite el enlace personal de activación y entrégalo a su destinatario; vence en 24 horas y se consume una sola vez. Esta entrega no depende de SMTP.
4. El usuario establece su contraseña de al menos 12 caracteres y entra por `/portal-referentes/<tenant>`. El modo de un laboratorio utiliza `local`; el multitenant utiliza el UUID del laboratorio incluido en el enlace.
5. Puede buscar por paciente o folio, filtrar fechas, consultar resultados y descargar el PDF. El listado tiene páginas de 25 órdenes. Las fechas usan la zona horaria registrada en el reporte.
6. Cambiar vínculos o correo, revocar una cuenta, emitir una recuperación o cambiar la contraseña cierra las sesiones correspondientes. Desactivar el portal cierra todas sus sesiones.

La institución ve exclusivamente órdenes cuyo referente principal es esa institución. Un médico ve órdenes donde es el referente principal o el médico solicitante. Compartir paciente o institución no abre el resto del expediente. El referente genérico Particular nunca concede acceso. Cada laboratorio mantiene sus propias cuentas, vínculos y sesiones.

## Publicación y documentos

La publicación exige `results_finalized=true`, estado Reportada/Entregada y metadatos suficientes. Un trigger transaccional crea una versión con resultados, nombres, unidades, referencias registradas, datos mínimos del paciente, configuración del reporte, composición de paquetes y antibiogramas. No incorpora integraciones, cobros, historia clínica ni notas internas de validación.

Reabrir retira la versión actual; volver a validar crea otra versión. Los endpoints de detalle y descarga vuelven a comprobar la asignación actual. El PDF vuelve a autorizar después de generarse, para impedir su entrega si durante la generación se retiró el reporte o se revocó la sesión. Los archivos ya descargados permanecen en manos de su destinatario.

Las órdenes históricas validadas con metadatos completos se incorporan automáticamente. Los resultados sin valores, nombres o referencias registradas, y los estudios/paquetes incompletos, se mantienen privados y se muestran en la revisión interna (hasta 100 filas). No se rellenan referencias históricas con el catálogo actual ni se modifica una cifra para habilitar su publicación. Las referencias explícitamente registradas como no aplicables pueden conservarse nulas.

`shared/resultReportPdf.mjs` contiene el diseño compartido con la impresión interna. El adaptador del servidor genera el PDF sin aceptar datos clínicos del navegador ni abrir URLs públicas de descarga. Los logotipos locales PNG/JPEG y los datos de imagen embebidos son compatibles; no se descargan imágenes desde dominios externos. Los resultados sin una clasificación histórica registrada conservan un estilo neutro, sin recalcular su interpretación con rangos actuales.

## Autenticación y auditoría

- Contraseñas con bcrypt, coste 12; límite de 72 bytes para evitar truncamiento implícito.
- Tokens de activación y sesiones aleatorios, almacenados únicamente mediante SHA-256.
- Cookie `labg40_referrer_session`, HttpOnly, Secure en producción, SameSite=Strict, restringida a `/api/referrer-portal`.
- Sesión con 30 minutos de inactividad y ocho horas absolutas; cinco fallos bloquean la cuenta 15 minutos. También hay limitación por IP.
- Mutaciones del portal exigen cabecera propia y origen coincidente. Las respuestas privadas llevan `Cache-Control: no-store`.
- Eventos de creación/cambio de cuentas, emisión de enlaces, contraseñas, ingresos, consultas, solicitudes de descarga y activación del portal se guardan en `referrer_portal_events`, sin resultados, contraseñas ni tokens.

API externa: `/api/referrer-portal/:tenant/{session,activate,password,orders}` y `/orders/:id[/pdf]`. Administración interna: `/api/referrer-portal-admin/{settings,accounts,referrers,review}` y `/accounts/:id[/activation]`.

## Validación y activación

La prueba `server/tests/referrerPortal.integration.test.js` utiliza exclusivamente un clúster desechable bajo `/tmp/labg40-referrer-portal-pg.*`, puerto 55483. Cubre migración repetible, aislamiento, permisos, activación, vencimiento, bloqueo, revocación, históricos, publicación/reapertura mediante endpoints de órdenes, antibiogramas, PDF multipágina y fechas. No necesita cuentas reales.

```bash
REFERRER_PORTAL_TEST_PGHOST=/tmp/labg40-referrer-portal-pg.DIRECTORIO \
  npm --prefix server run test -- tests/referrerPortal.integration.test.js
npx vitest run src/components/modules/referrers/__tests__/ReferrerPortal.test.jsx \
  src/components/modules/referrers/__tests__/ReferrerExperience.test.jsx \
  src/components/modules/orders/report_utils/__tests__/pdfEmailOutput.test.js \
  src/components/modules/patients/__tests__/PatientExperience.test.jsx
npm run build -- --outDir build/referrer-portal
```

Las pruebas antiguas `workOrders.fullDeliveryFlow`, `workOrders.resultsEndToEndSecurity` y `referrers.rbac` presuponen registro público/login del entorno anterior y no pasan con la configuración multitenant actual. No se incluyen como validación aprobada. Los flujos de publicación y permisos de esta entrega se verifican con las rutas reales conectadas a bases aisladas en la nueva prueba.

Para publicar el build preparado:

```bash
sudo bash /home/gaibarra/labg40/deploy/activate-referrer-portal.sh
```

El script verifica hashes, reaplica la versión final e idempotente de 027, respalda la interfaz, conserva assets anteriores, reinicia la API y verifica la publicación y el rechazo de consultas anónimas. La reaplicación es deliberada: el temporizador de migraciones de este servidor puede haber registrado 027 antes de la activación del build final. Los portales nuevos permanecen desactivados hasta habilitarlos desde Referentes; una reaplicación conserva su estado existente.

Para retirar acceso externo sin afectar las órdenes, desactiva el portal desde su pestaña. Conserva las tablas y las versiones para auditoría; no elimines la migración como método de reversión. El respaldo del script permite recuperar la interfaz anterior si fuera necesario.
