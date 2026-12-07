# Órdenes: continuidad visual y recuperación operativa

Actualización del 6 de diciembre de 2026.

La sección de Órdenes comparte el lenguaje visual del dashboard, Pacientes, Estudios, Referentes y Paquetes: encabezado `SectionHero`, superficies, colores, estados, controles y ventanas portadas con tema claro y oscuro.

## Cambios

- Encabezado con acción Nueva Orden, ayuda identificada y búsqueda etiquetada por folio o paciente.
- Listado con folio destacado, paciente, número de conceptos, estado y acceso directo a resultados. La paginación del servidor se conserva; las páginas de hasta 25 filas usan desplazamiento natural. En pantallas de hasta 1279 px las filas se presentan como tarjetas.
- Registro organizado en paciente/referencia, estudios/paquetes e importes/seguimiento. Selectores etiquetados, aviso antes de elegir referente, estado inicial sin conceptos y acciones de quitar identificadas por nombre.
- Estilos compartidos en captura de resultados, antibiograma, comprobante, hoja de trabajo, etiquetas, reporte final, asistente IA, sus vistas previas y ayuda. Las tablas amplias de antibiograma tienen desplazamiento propio y campos accesibles.
- Errores persistentes y reintento separados para catálogos y listado. La búsqueda intentada se conserva al fallar, evitando reintentos automáticos continuos. Nueva Orden espera los catálogos, incluso al llegar con `action=new`.
- La confirmación de eliminación se monta fuera del menú. Cancelar devuelve una página operable y las órdenes concluidas/reportadas mantienen la eliminación deshabilitada.
- El formulario tolera precios guardados como cadenas numéricas al mostrarlos.

Se conservan las reglas de tarifas, cálculos, estados y validación clínica existentes. Esta entrega no modifica el backend, las migraciones, los documentos impresos ni el flujo clínico de procesamiento.

## Verificación

- ESLint sobre Órdenes, sus componentes, el selector compartido y pruebas asociadas.
- 45 pruebas en 10 archivos: navegación desde Pacientes/dashboard, conservación de filtros, tarifas, resultados, autenticación de impresión, composición/evaluación de reportes, recuperación de cargas y acciones del listado.
- Compilación de producción de Vite.
- Revisión de navegador con datos sintéticos y solicitudes API interceptadas: 1440, 1280, 1024, 390 y 320 px; temas claro y oscuro; ventanas y menús; nuevas órdenes, importes, captura, antibiograma, comprobantes, hojas de trabajo, etiquetas, reportes, ayuda, eliminación cancelada, carga fallida y movimiento reducido.
- La revisión visual no crea ni elimina órdenes reales y no prueba impresoras físicas ni sustituye la validación clínica del laboratorio.

Artefactos de verificación: `/tmp/labg40-orders-{build,tests,lint,visual}.log`, capturas `/tmp/labg40-orders-*.png`. El manifiesto de publicación y la ubicación del respaldo se guardan en `/tmp/labg40-orders-deploy.json`.

## Ajuste posterior: hoja de trabajo compacta de una página

La modalidad compacta usa ahora un documento tamaño carta con márgenes internos de 0.35 pulgadas, encabezado en flujo normal y área de estudios ajustada a la altura disponible. El distribuidor mide el contenido real, prueba entre dos y seis columnas y selecciona la mayor escala que cabe; cuando reduce el texto, aprovecha todo el ancho de la página. No elimina estudios ni parámetros. Para órdenes excepcionalmente extensas la letra se reduce para respetar la página única; sigue disponible el formato estándar.

La vista previa y la impresión usan exactamente el mismo HTML. Se espera la carga de fuentes y se vuelve a medir antes de imprimir. También se escaparon los textos dinámicos del documento y se corrigió la referencia de impresión directa conforme a la versión instalada de react-to-print.

Verificación adicional: PDFs con 0, 8, 80, 250 y 600 parámetros, una página carta en todos los casos; extracción de texto y límites visuales para comprobar que cada parámetro está incluido. La aplicación compilada genera el mismo HTML en vista previa e impresión. Lint correcto y 25 pruebas existentes de reportes/resultados aprobadas. Artefactos: `/tmp/labg40-worksheet-{pdf,app,build,tests,lint}.log`, PDFs `/tmp/labg40-worksheet-*.pdf` y manifiesto `/tmp/labg40-worksheet-deploy.json`.
