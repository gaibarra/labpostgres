# Pacientes e historial privado

Implementación del 6 de diciembre de 2026.

## Uso por el laboratorio

- En **Pacientes**, buscar por nombre, expediente (`P000001`), correo o teléfono. El filtro permite consultar activos, archivados o todos. La búsqueda y la página se conservan al volver del expediente.
- El formulario conserva la escritura del nombre, admite correo opcional, permite borrar datos opcionales y comprueba fecha de nacimiento y teléfonos. Advierte sobre coincidencias de nombre y nacimiento; no fusiona expedientes automáticamente. Solicita confirmación antes de descartar cambios.
- **Nueva orden** y **Guardar y Registrar Orden** recuperan al paciente por su identificador, incluso si está fuera del primer grupo del directorio.
- **Archivar** conserva órdenes, pagos y resultados y revoca el acceso privado. Restaurar habilita nuevas atenciones; no reactiva enlaces revocados.
- **Eliminar sin registros** solo funciona si no existen referencias al paciente. La base de datos bloquea los borrados asociados, incluidos los que antes hubieran borrado órdenes en cascada.
- WhatsApp se ofrece cuando el teléfono contiene prefijo internacional `+`. Abrir correo o WhatsApp no envía mensajes automáticamente.

## Entregar acceso al paciente

1. Abrir el expediente y seleccionar **Dar acceso al paciente**, o usar **Más acciones → Dar acceso al historial** en el listado.
2. Verificar la identidad y pulsar **Generar acceso privado**. Se requieren permisos `patients.update` y `orders.send_report`.
3. Copiar el enlace y entregar el código de ocho dígitos. El código se muestra en esa generación; no se puede recuperar después. Entregarlos por canales separados cuando sea posible.
4. El paciente abre el enlace e introduce el código. No necesita una cuenta de usuario del laboratorio.
5. Para retirar el acceso, usar **Revocar accesos**. Generar otro acceso también invalida los anteriores y sus sesiones.

El enlace dura 30 días. La sesión dura hasta 30 minutos y nunca supera el vencimiento del enlace. Cinco códigos incorrectos bloquean ese acceso por 15 minutos. Existe también un límite de intentos por IP.

El portal muestra exclusivamente órdenes `Reportada` y `Entregada`. El expediente del personal también admite `Concluida`. El paciente puede buscar por estudio, parámetro o folio, filtrar fechas, abrir cada atención y comparar parámetros con identificador, unidad y método registrado compatibles. **Imprimir o guardar PDF** incluye todas las atenciones del filtro actual. Es un resumen del historial; los informes oficiales se solicitan al laboratorio.

## Integridad histórica

Los nuevos valores capturados desde la aplicación conservan nombre de estudio/parámetro, unidad, método aplicable, referencia textual y fecha de captura en el JSON del resultado. Guardar un valor sin cambios preserva sus metadatos anteriores, incluida su ausencia.

Los resultados antiguos sin unidad o referencia se identifican explícitamente. No se reconstruyen con rangos del catálogo actual. Valores como `<5`, intervalos o texto no se convierten parcialmente a números. Las gráficas requieren unidades conservadas e identidad del parámetro; no se convierten unidades ni se interpretan resultados automáticamente.

## API y aislamiento

Las rutas del laboratorio usan JWT, resolución de tenant y permisos de pacientes para leer/crear/actualizar/eliminar. `/api/patients/access` informa las acciones permitidas. Las acciones de historial privado requieren además `orders.send_report`. Crear órdenes exige `work_orders.create` y verifica dentro de una transacción que el paciente siga activo.

Rutas del portal, independientes de los proveedores y la autenticación del personal:

- `POST /api/patient-portal/:tenant/session`: valida enlace y código, establece cookie HttpOnly, SameSite=Strict y Secure en producción.
- `GET /api/patient-portal/:tenant/history`: deriva el paciente de la sesión; no acepta un identificador de paciente del cliente. Revalida tenant, vencimientos, revocación y archivo.
- `DELETE /api/patient-portal/:tenant/session`: cierra la sesión y elimina la cookie.

Se requiere el proxy del mismo origen `/api` y HTTPS en producción. El token va en el fragmento del enlace; la página lo retira de la barra de direcciones al abrirse y lo envía únicamente en el cuerpo de autenticación. Las credenciales no se guardan en localStorage. La base de datos conserva hashes del token y de la sesión, y scrypt con sal para el código. Las respuestas del portal y de generación de acceso usan `Cache-Control: no-store`. Los eventos de emisión, revocación, consulta y archivo no contienen el código ni el token.

## Migración y activación

`sql/tenant_migrations/022_patient_records_and_portal.sql` agrega número de expediente, archivo, contacto preferido y tablas de accesos, sesiones y eventos. Sustituye las claves foráneas a pacientes con `CASCADE`, `SET NULL` o `SET DEFAULT` por `RESTRICT`, conservando los registros existentes. Es repetible y debe ejecutarse en una transacción.

La migración ya se aplicó a Hematos: versión 22; recuentos de pacientes y órdenes sin cambios. El provisionador aplica esta migración automáticamente a tenants nuevos. Para instalaciones de una sola base existe la copia `sql/20261206_patient_records_and_portal.sql`, que debe ejecutarse con `psql -1` en la base correspondiente antes de activar el código.

La compilación de revisión está en `/tmp/labg40-patients-build`; no sustituye `dist`. Para activar frontend y API en este servidor:

```bash
npm run build && sudo systemctl restart labg40-api.service
```

## Validación

- Suite frontend completa: 94 pruebas en 39 archivos.
- Backend específico: 11 pruebas sobre dos bases desechables de PostgreSQL; incluye permisos, aislamiento, intentos fallidos, vencimiento de enlace y sesión, revocación, archivo, rechazo de nuevas órdenes para archivados, integridad referencial y metadatos históricos.
- Compilación de producción y lint.
- Revisión con Chromium en escritorio y móvil usando exclusivamente datos sintéticos; navegación, aviso de cambios sin guardar, emisión de acceso, entrada al portal, filtros, gráfica, impresión y cierre de sesión.

Las pruebas de backend específicas se pueden repetir con un clúster desechable cuyo directorio de socket comience por `/tmp/labg40-patients-pg.` y puerto 55469:

```bash
PATIENT_TEST_PGHOST=/tmp/labg40-patients-pg.DIRECTORIO npm --prefix server run test -- tests/patientRecords.portal.test.js
NODE_ENV=test npx vitest run
npm run lint
```
