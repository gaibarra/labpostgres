# Continuidad visual de Paquetes

Actualización del 6 de diciembre de 2026.

## Cambios

- Encabezado `SectionHero`, barra de búsqueda y panel con los estilos compartidos `lab-experience`, siguiendo Dashboard, Pacientes, Estudios y Referentes.
- Desplazamiento natural de la página, sin el contenedor anterior de altura fija.
- Tabla y tarjetas móviles con superficies, colores, bordes, iconos y tipografía compartidos. Composición expandible que conserva el orden recibido.
- Menús con tema explícito para portales; controles con nombres accesibles y estados de foco.
- Formulario con un solo título y una sola lista de componentes seleccionados, con quitar, subir, bajar y arrastrar. Selectores de estudios y paquetes conservados.
- Formularios, ayuda, confirmación de eliminación, carga, errores y vacío homogéneos en modo claro y oscuro.
- Presentación de importes en MXN, diferenciando cero explícito de «Sin tarifa».
- Estado visible de fallo de carga con reintento. Mensajes de ayuda y eliminación ajustados para no prometer limpieza de todas las tarifas, que el flujo actual todavía no garantiza.

## Comprobaciones

ESLint de los componentes modificados y build de producción Vite. Prueba de navegador con datos sintéticos: escritorio, composición expandida, menús, nuevo/editar, búsqueda de estudios, reordenamiento, ayuda, confirmación de eliminación, modo oscuro, 390 px, 320 px, estados vacío y error, y preferencia de movimiento reducido. Sin errores JavaScript ni desbordamientos horizontales de página o ventanas. No se crearon, editaron ni eliminaron paquetes reales durante la comprobación.

## Alcance

Esta entrega completa la continuidad visual. El guardado transaccional, las protecciones de dependencias y la revisión integral de permisos identificados en la auditoría operativa siguen pendientes de implementación. No se modificaron rutas del servidor ni el cálculo de tarifas por referente.

## Publicación

Build en `/tmp/labg40-packages-build`. Publicación de frontend con respaldo previo de `dist`, conservación de assets anteriores y sustitución atómica de `index.html`. No requiere reiniciar la API ni ejecutar migraciones.
