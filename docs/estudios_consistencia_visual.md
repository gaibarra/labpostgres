# Consistencia visual de Estudios

Estudios utiliza el mismo `SectionHero` y los mismos tokens de `lab-experience.css` que Dashboard y Pacientes. El tema cubre la página y los controles renderizados mediante portales, que necesitan declarar `lab-experience` para heredar la paleta correctamente.

## Elementos cubiertos

- Encabezado, acciones principales, buscador, selector de tamaño y paginación.
- Tabla, tarjetas móviles, categorías, claves, precios y acciones por estudio.
- Estados de carga, búsqueda vacía y error.
- Formulario de estudio, secciones de identificación y muestra, parámetros y controles de guardado.
- Editor de parámetros, rangos de referencia y listas desplegables.
- Asignación de precios por referente.
- Asistencia IA, progreso y previsualización.
- Ayuda, eliminación, confirmación y aviso de clave duplicada.

Los colores de acciones usan `primary`, `accent` y `destructive`. Los tonos secundarios proceden de `lab-tone-*`. Las superficies usan `lab-panel`; los formularios internos, `lab-form-section`. Las ventanas usan `lab-study-dialog` y sus desplegables, `lab-study-popover`. Los estilos nuevos se limitan a Estudios; `EmptyState` acepta una clase opcional sin cambiar su apariencia en otros módulos.

El listado utiliza el desplazamiento de la página. Las ventanas se ajustan a la altura disponible con desplazamiento interno; las tablas anchas se desplazan horizontalmente dentro de su contenedor. La vista móvil conserva las mismas acciones y el mismo formato monetario que la tabla. Se respeta la preferencia de movimiento reducido del sistema visual compartido.

## Verificación

- Compilación de producción y ESLint del código modificado.
- Suite existente de Estudios: 20 archivos, 28 pruebas aprobadas.
- Revisión de navegador con API simulada, sin escrituras a datos reales: escritorio, modo oscuro, anchos de 390 y 320 píxeles; edición, parámetros, referencias, precios, ayuda, IA, eliminación y búsqueda vacía.
- Comprobación de límites de ventanas, ausencia de desbordamiento horizontal de página y errores de ejecución.

La actualización afecta a la presentación y los nombres accesibles de los controles. No requiere migraciones ni reinicio del backend.

## Publicación

Frontend publicado el 6 de diciembre de 2026 con reemplazo atómico de `dist/index.html`. Se conservaron los assets anteriores para sesiones abiertas y un respaldo en `/tmp/labg40-studies-frontend-backup-nj693kpn/dist`. El índice público y los assets principales se comprobaron por SHA-256 contra la compilación revisada. La API continuó saludable.
