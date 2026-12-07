# Portal del propietario, crecimiento y suscripciones

El portal independiente está en `/propietario`; utiliza cuenta, cookie y segundo factor propios. La cuenta Administrador de un laboratorio no permite entrar. Las interfaces reutilizan la identidad visual del dashboard y cuentan con adaptación móvil.

## Flujo operativo

1. En **Directorio por ciudad**, Mérida, Yucatán ya está definida con claves INEGI 31/050/0001 y zona `America/Merida`. Agrega ciudades usando sus claves oficiales.
2. **Consultar DENUE** crea un trabajo paginado por localidad. Se consultan establecimientos de salud; cada entrada conserva fuente, identificador y fecha. DENUE no es un padrón de todos los médicos. Los directorios profesionales e institucionales se incorporan mediante la importación JSON, siempre con fuente publicada.
3. Revisa nombres, homónimos, contacto y sucursales. Marca los registros verificados. Los laboratorios verificados pasan a **Prospectos**; médicos e instituciones verificados quedan disponibles para precarga. No se inventan contactos ni se afirma cobertura exhaustiva.
4. Documenta contacto, sistema actual, actividades, etapas y siguientes acciones. Una sucursal se vincula a su organización matriz antes de preparar un tenant. Las fuentes con identidad repetida no se duplican; nombres iguales nunca se fusionan automáticamente.
5. Genera una presentación personal. Tiene un recorrido interactivo de 60 segundos y admite un MP4 HTTPS en Configuración. El enlace expira en 30 días. Se registran aperturas, no visualizaciones completas. No se envían correos, WhatsApp ni publicaciones automáticamente.
6. Prepara uno o hasta 20 prospectos verificados por lote. El worker crea cada base con un rol separado; copia el catálogo aprobado de Hematos, remapea IDs y agrega referentes verificados de esa ciudad. No copia pacientes, órdenes, contraseñas, convenios ni tarifas negociadas. El usuario inicial recibe un enlace de activación de siete días, generado explícitamente desde Laboratorios.
7. El tenant empieza en **preparación**: permite configurar catálogo, usuarios, tarifas y formatos, pero no crear pacientes ni órdenes. La demostración pública utiliza contenido de ejemplo separado de datos clínicos.
8. **Iniciar adaptación** es una decisión del propietario. Inicia tres meses naturales gratuitos y habilita la operación. Aceptar la invitación, visitar una demostración o crear la base no inicia el plazo.
9. Revisa los hitos de configuración y las métricas agregadas: personal conectado, órdenes reales, reportes finalizados y días con actividad. Los catálogos precargados no cuentan como adopción. Las métricas no muestran pacientes.
10. El administrador del laboratorio entra a `/suscripcion` desde Configuración para consultar su acuerdo y autorizar el cobro alojado en Mercado Pago. Su enlace de acceso incorpora `?tenant=identificador` para evitar ambigüedad de correos entre laboratorios.

## Reglas comerciales implementadas

- Base: **$500.00 MXN finales mensuales**, desde el cuarto mes, con importe individual por tenant.
- Tres **meses naturales**, con aniversario anclado al día original y ajuste al último día del mes. La zona comercial queda fijada al activar. No se usan 90 días como sustituto.
- Mensualidades por adelantado, importes enteros en centavos e identidad única por tenant/inicio del período. Repetir el worker no duplica obligaciones.
- Cambiar la tarifa base solo afecta nuevos acuerdos. Cambiar la individual afecta el próximo período no emitido. Si hay un cobro automático actual pendiente, primero debe conciliarse antes de alterar su siguiente importe.
- Hematos permanece exento. Los tenants anteriores quedan sin acuerdo iniciado y conservan acceso; no se generan cobros retroactivos.
- Avisos de fin de prueba (15, 7 y 1 días), deuda y pagos rechazados/revertidos. El propietario decide la suspensión, nunca un temporizador de impago.
- Suspensión comercial: consulta de resultados existentes, descargas autorizadas y pagos siguen disponibles; se bloquean mutaciones de negocio, IA y cargas de archivos. Es independiente del estado técnico del tenant.
- La suspensión detiene nuevas mensualidades locales y solicita pausar Mercado Pago. La interfaz conserva **pausa pendiente** hasta confirmación. Mantiene deudas anteriores.
- Reactivación manual después de regularizar deuda y confirmar la pausa. Conserva el período pagado que aún esté vigente o inicia uno nuevo, sin conceder otra prueba gratuita.
- No se exige tarjeta durante la adaptación. Si la autorización es tardía, el mandato comienza en el siguiente aniversario futuro; las mensualidades anteriores se pagan por enlaces separados. Un pago en proceso impide emitir otro intento de checkout.
- Los comprobantes del proveedor y el historial comercial no sustituyen la emisión fiscal de CFDI; esta integración no emite CFDI de la plataforma.

## Datos, seguridad y operación

El esquema maestro contiene contratos, cuentas del propietario, CRM, directorio, obligaciones, movimientos, eventos, trabajos y auditoría. No contiene resultados clínicos. Las copias del directorio son independientes: una actualización compara la versión importada con la copia local bajo bloqueo; conserva cualquier campo editado por el laboratorio y reporta conflictos. La precarga no crea cuentas en el portal de referentes ni permisos de resultados.

La sesión propietaria es HttpOnly, SameSite=Strict, con CSRF, comprobación de origen y límite de intentos. El TOTP se cifra con AES-256-GCM; sus códigos no se reutilizan. Los códigos de recuperación se guardan mediante hash y se consumen una sola vez. No hay registro público de propietarios.

Los límites de usuarios activos, sucursales activas, órdenes creadas por mes y archivos son inicialmente ilimitados. Se aplican con bloqueos y triggers locales para resistir concurrencia. La fecha de creación de la cuota de órdenes la fija el servidor, independientemente de la fecha clínica capturada; borrar una orden no recupera cuota mensual. Las reducciones no eliminan datos. Los cambios de límites se procesan con una cola durable y muestran estado pendiente hasta confirmación. El tamaño de la base se informa por separado. Las mediciones se actualizan aproximadamente cada 15 minutos y conservan su fecha/error cuando un laboratorio no responde.

Los trabajos usan deduplicación, bloqueo, reintentos con espera y estado de revisión; el worker no ejecuta SQL/shell aportado por HTTP. Una base preexistente sin marca de aprovisionamiento no se adopta ni elimina. Un fallo de proceso continúa desde pasos confirmados; conserva la procedencia del catálogo incluso si se pierde la respuesta de la copia. Un caso no verificable requiere revisión explícita.

## Instalación

Las migraciones nuevas están en `server/platform/schema`, **fuera** del directorio observado por el temporizador anterior. No se ejecutan por crear archivos en el repositorio.

La compilación revisable está en `build/owner-platform`. El instalador verifica su manifiesto, instala esquemas, respalda la interfaz, instala el worker y comprueba que el propietario no permita acceso anónimo:

```bash
sudo bash /home/gaibarra/labg40/deploy/activate-owner-platform.sh
```

El instalador crea `/etc/labg40/platform-api.env` con una clave aleatoria de cifrado, portal habilitado y **cobros deshabilitados**. Conserva un archivo existente. Nunca cambies la clave de cifrado sin migrar los secretos TOTP. Respalda las bases y este archivo por separado.

### Cuenta propietaria

Correo confirmado: **gonzalo@g40.online**. Está preparado en `deploy/platform-owner.json`; el alta lo utiliza por defecto cuando el archivo privado omite `email`. Definir este correo no crea todavía una sesión ni sustituye la contraseña y el segundo factor.

Crea un archivo privado fuera del repositorio, con permisos `0600`, que contenga:

```json
{"email":"gonzalo@g40.online","password":"una contraseña larga y exclusiva"}
```

Luego ejecuta:

```bash
sudo node /home/gaibarra/labg40/server/scripts/bootstrapPlatformOwner.js /ruta/privada/owner.json
```

El comando lee la configuración privada del portal. Crea `labg40-owner-recovery.json` en el mismo directorio, también `0600`, con URI TOTP y diez códigos de recuperación. Importa la URI en tu autenticador, guarda los códigos en tu gestor de contraseñas y elimina los archivos de alta. No se imprimen secretos ni se pasa contraseña por argumentos de consola. El comando no reemplaza propietarios existentes.

### Credenciales y rol de aprovisionamiento

En `/etc/labg40/platform-api.env` configura, por un canal seguro:

```dotenv
PLATFORM_ENABLED=1
PLATFORM_PUBLIC_URL=https://labg40.com
PLATFORM_BILLING_ENABLED=0
LABG40_MP_LIVE=0
LABG40_MP_ACCESS_TOKEN=<aplicación dedicada de LabG40>
LABG40_MP_WEBHOOK_SECRET=<firma dedicada>
LABG40_MP_COLLECTOR_ID=<cuenta receptora>
DENUE_API_TOKEN=<token de INEGI>
```

La clave `PLATFORM_ENCRYPTION_KEY` generada por el instalador debe conservarse.

En `/etc/labg40/platform-worker.env`, solo legible por root, coloca `PROVISION_PGUSER` y `PROVISION_PGPASSWORD`: un rol de PostgreSQL con CREATEDB y pertenencia al rol de ejecución tenant para crear las nuevas bases con ese propietario. No asignes CREATEDB adicionalmente al proceso HTTP. El worker del sistema utiliza el usuario separado `labg40-platform`; no necesita escribir el repositorio. Revisa permisos existentes del rol HTTP en tu despliegue.

Después de cambiar variables, reinicia `labg40-api.service`; el siguiente worker toma la nueva configuración. Su temporizador corre cada minuto. Consulta estados en Trabajos y seguimiento, o:

```bash
sudo systemctl status labg40-platform-worker.timer
sudo journalctl -u labg40-platform-worker.service --since today
```

### Mercado Pago: puesta en servicio

Se revisó como referencia `/home/gaibarra/manual_contable_ai`, cuyo flujo existente es Checkout Pro para donaciones. No se modificaron sus archivos, credenciales ni webhook. LabG40 usa la misma cuenta comercial si así se configura, pero una aplicación y firma dedicadas.

Registra `https://labg40.com/api/billing/mercadopago/webhook` para `payment`, `subscription_preapproval`, `subscription_authorized_payment` y `topic_chargebacks_wh`. La integración verifica HMAC, consulta el recurso autenticado y valida referencia, moneda, importe, cuenta receptora y entorno de los pagos. No confía en el estado recibido en el callback ni en la URL de retorno. Los movimientos son versionados y el neto descuenta devoluciones; un intento rechazado no borra un pago aprobado anterior.

Antes de habilitar producción, ejecuta una compra con cuentas de prueba, confirma primer vencimiento futuro, duplicado/reintento de webhook, autorización tardía, pausa, reactivación y devolución. Las pruebas automatizadas utilizan un proveedor simulado; no acreditan la configuración de una cuenta real. Cambia `PLATFORM_BILLING_ENABLED=1` únicamente para el entorno validado; `LABG40_MP_LIVE=1` exige pagos `live_mode=true`.

Una autorización cancelada por el cliente se presenta como cancelada y requiere revisión para renovarla; no se reemplaza silenciosamente por otro mandato. Los cambios remotos inciertos quedan pendientes y no se anuncian como cobros o pausas exitosos.

Fuentes oficiales: [suscripción sin plan y pago pendiente](https://www.mercadopago.com.mx/developers/es/docs/subscriptions/integration-configuration/subscription-no-associated-plan/pending-payments), [webhooks de suscripciones](https://www.mercadopago.com.mx/developers/es/docs/subscriptions/additional-content/your-integrations/notifications/webhooks), [facturas recurrentes](https://www.mercadopago.com.mx/developers/es/reference/online-payments/subscriptions/get-authorized-payment/get), [API DENUE](https://www.inegi.org.mx/servicios/api_denue.html).

## Pruebas y reversión

`server/tests/platform.integration.test.js` requiere un clúster desechable señalado por `PLATFORM_TEST_PGHOST`; comprueba el prefijo temporal antes de crear bases. Nunca lo apuntes a producción. Incluye aprovisionamiento real aislado, concurrencia, cobros, identidad, invitaciones y directorio. Las pruebas de interfaz están en `src/components/platform/__tests__/OwnerPortal.test.jsx`.

Para retirar la interfaz, restaura el respaldo generado y detén el temporizador. No deshabilites el control comercial cuando ya haya contratos suspendidos sin una decisión explícita: quitarlo reabriría operaciones. Desactivar el worker tampoco pausa mandatos remotos; confirma primero su estado en Mercado Pago. Las tablas permanecen para conservar el historial.


## Validación de esta entrega

- 28 pruebas de backend aprobadas en PostgreSQL desechable. Incluyen acceso real
  con el administrador de un tenant recién creado y rechazo en otro tenant.
- 8 pruebas de interfaz/cliente aprobadas.
- 18 comprobaciones visuales aprobadas en 1440×1000 y 390×844, sin errores de
  ejecución ni desbordamiento horizontal del documento. Los datos visuales son
  ficticios. Script reproducible: `tools/qa-owner-platform.cjs`, con Playwright
  y una vista previa local de la compilación.
- Compilación de producción generada en `build/owner-platform`.
- No se ejecutaron cobros, campañas, importaciones remotas ni aprovisionamientos
  de clientes en producción. No se han cargado todos los médicos/laboratorios de
  Mérida: la carga real depende del token DENUE y la revisión de fuentes.
- Publicación pendiente de `sudo`, alta privada del propietario y configuración
  de credenciales externas. La integración de pagos aún requiere prueba con la
  aplicación dedicada y cuentas de prueba de Mercado Pago.

## Búsqueda amplia del directorio (7 de diciembre de 2026)

En **Directorio por ciudad**, escribe en **Buscar en todos los campos** y pulsa
**Buscar** o Enter. **Limpiar búsqueda** elimina el texto aplicado. La consulta
abarca todos los registros de la ciudad y revisión seleccionadas antes de paginar;
selecciona **Todos** en Revisión para incluir verificados y descartados.

Se buscan nombre, tipo, especialidad, domicilio, teléfono, correo, sitio web,
redes sociales, fuente, identificador y URL de origen, notas, identificadores del
registro/ciudad, fecha de revisión y número de revisión, además de ciudad, estado
y claves INEGI. Se reconocen los nombres en español de tipo y estado. Las palabras
se combinan entre campos, sin distinguir mayúsculas ni acentos; los teléfonos se
pueden escribir con o sin separadores. `%` y `_` son caracteres literales.
El texto admite hasta 200 caracteres. Cambiar la consulta o filtros vuelve a la
primera página. La tabla muestra juntos correo y teléfono cuando existen ambos.

La actualización no requiere migraciones ni nuevas credenciales. Publicar la
compilación validada y reiniciar la API requiere privilegios de administrador:

```bash
sudo bash /home/gaibarra/labg40/deploy/activate-directory-search.sh
```

El script comprueba las sumas del paquete, respalda la interfaz, reinicia la API,
verifica salud/autenticación y publica el nuevo índice. Conserva los archivos de
versiones anteriores para sesiones abiertas y no cambia datos ni suscripciones.
Después de ejecutarlo, recarga el portal.
