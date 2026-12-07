# Corrección del adjunto del reporte por correo

6 de diciembre de 2026.

El cliente solicitaba `generatePdfContent(..., { mode: 'base64' })`, pero el generador solo devolvía contenido para los modos blob. La solicitud de correo podía salir sin `pdfBase64`. Además, al fallar el envío automático se abría un `mailto:` que afirmaba adjuntar el reporte, aunque ese mecanismo no puede añadir archivos.

## Corrección

- El generador devuelve los bytes del reporte completo en base64, sin abrir ventanas ni descargar el documento durante el envío.
- El correo genera el archivo una sola vez. Antes de llamar a la API se verifica que el adjunto exista y tenga encabezado PDF.
- Se envía el destinatario del paciente cuando está disponible y se confirma que el servidor de correo acepte el mensaje antes de mostrar éxito.
- Se evita el doble envío mientras se procesa la solicitud.
- Los errores permanecen visibles; se elimina la alternativa automática `mailto:` que producía un mensaje sin adjunto.
- El servicio de correo existente recibe el PDF completo y lo adjunta mediante Nodemailer. No se modificó el backend de producción en esta corrección.

## Verificación

- 34 pruebas de frontend (reportes, resultados, generación PDF y envío) y una prueba del servicio con transporte MIME en memoria.
- Verificación de que los bytes del adjunto MIME son idénticos al PDF suministrado.
- Navegador con la compilación de producción y API interceptada: adjunto válido, folio y resultados presentes, botón deshabilitado durante el envío, manejo de error sin navegación ni ventanas de correo local.
- PDF sintético de 11,817 bytes y solicitud de 15,924 bytes; no se enviaron mensajes reales ni se modificaron datos de pacientes. La aceptación de SMTP no equivale a confirmación de entrega en la bandeja del destinatario.
- Build y lint correctos.

Artefactos: `/tmp/labg40-email-{app,tests,mime,regression,build,lint}.log`, `/tmp/labg40-email-attachment.pdf`. Publicación y respaldo: `/tmp/labg40-email-deploy.json`.

## Corrección del límite de tamaño (posterior)

El reporte real reveló un segundo problema: `express.json()` usaba el límite predeterminado de 100 KB; el manejador genérico lo presentaba como 500 con traza. Nginx tenía además su límite predeterminado de 1 MB. La prueba anterior de 15,924 bytes no cubría este caso.

- El middleware `server/middleware/jsonBody.js` admite solicitudes JSON de hasta 12 MB exclusivamente en POST `/api/work-orders/:id/send-report/email`, suficiente para un PDF de 8 MB codificado en base64 y sus metadatos.
- Las demás rutas y métodos conservan el límite predeterminado. Un exceso devuelve HTTP 413 y código `PAYLOAD_TOO_LARGE`, sin traza interna.
- La ubicación específica de Nginx usa el mismo límite de 12 MB. Se mantiene el resto de la configuración del sitio.
- 10 pruebas aprobadas de adjunto y límites; prueba adicional con instancias aisladas reales de Nginx y Express: adjuntos de 150 KB, 2 MB y 8 MB llegaron completos, con la misma suma SHA-256. Ningún correo real se envió.

Activación pendiente de privilegios de administrador:

```bash
sudo bash /home/gaibarra/labg40/deploy/activate-report-email-size.sh
```

El script respalda la configuración actual, modifica solo la ubicación de correo, valida Nginx, reinicia `labg40-api.service`, comprueba salud y recarga Nginx. Finalmente verifica una solicitud sintética de 8 MB sin credenciales: debe alcanzar la autenticación (401), sin consultar pacientes ni enviar correo. No requiere build de frontend ni migraciones. Logs de pruebas: `/tmp/labg40-email-size-{tests,proxy}.log`.
