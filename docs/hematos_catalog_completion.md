# Actualización del catálogo de Hematos — 6 de diciembre de 2026

Estado: aplicada y verificada en la base del tenant activo `hematos`. La actualización cubre los cambios sustentados; conserva pendientes explícitos para información que no puede deducirse del nombre del estudio.

| Concepto | Antes | Después |
|---|---:|---:|
| Estudios sin parámetros | 31 | 4 |
| Estudios sin indicaciones | 58 | 0 |
| Estudios sin muestra | 4 | 1 |
| Estudios sin tiempo de entrega | 12 | 12 |

Se añadieron 132 parámetros a 27 estudios y 58 textos de preparación del paciente. Se completaron muestra y recipiente de gasometría, T-Uptake y T4 Yodo; Coombs directo se corrigió de suero/tubo amarillo a sangre total con EDTA/tubo con EDTA.

Los 146 intervalos agregados son copias exactas de las definiciones locales reutilizadas (ASO, biometría hemática, inmunoglobulinas, saturación de transferrina y coagulación). No se generaron intervalos nuevos, puntos de corte, fórmulas, interpretaciones automáticas ni resultados de pacientes. Se preservaron los precios, paquetes, plazos configurados, parámetros e intervalos preexistentes. Los parámetros nuevos que no proceden de otra definición local no tienen rangos automáticos.

## Estudios con parámetros incorporados

| Estudio | Parámetros | Procedencia |
|---|---:|---|
| Perfil Inmunoglobulinas (IgG, IgM, IgE e IgA) | 4 | Catálogo local: IGG_SERICA; Catálogo local: IGM_SERICA; Catálogo local: IGE_TOTAL; Catálogo local: IGA_SERICA |
| Papanicolaou | 6 | Plantilla de captura sin rangos automáticos |
| Saturación de transferrina (reportado) | 1 | Catálogo local: INDICE_DE_SATURACION_DE_TRANSFER |
| Prenupciales Pareja + VIH | 6 | Plantilla de captura sin rangos automáticos |
| Hepatitis C (Cromatografia) | 1 | Plantilla de captura sin rangos automáticos |
| Coproparasitoscopico 3 | 7 | Plantilla de captura sin rangos automáticos |
| TP y TTPa | 5 | Catálogo local: TP_TIEMPO_DE_PROTROMBINA; Catálogo local: TTPA_PF |
| Prueba de Embarazo Orina | 1 | Plantilla de captura sin rangos automáticos |
| Clostridium | 1 | Plantilla de captura sin rangos automáticos |
| Gasometría Arterial o venosa | 9 | Plantilla de captura sin rangos automáticos |
| Hemocultivo | 6 | Plantilla de captura sin rangos automáticos |
| NT-proBNP | 1 | Plantilla de captura sin rangos automáticos |
| Formula roja | 8 | Catálogo local: BH |
| Inmunoglobulina D (IgD) | 2 | Plantilla de captura sin rangos automáticos |
| Formula Blanca | 12 | Catálogo local: BH |
| pH y Azucares Reductores | 3 | Plantilla de captura sin rangos automáticos |
| Prenupciales Pareja | 4 | Plantilla de captura sin rangos automáticos |
| Subplobación de Linfocitos Cd4/Cd8 | 9 | Plantilla de captura sin rangos automáticos |
| ASO | 1 | Catálogo local: ASO_ANTIESTREPTOLISINA_O |
| PSA libre | 1 | Plantilla de captura sin rangos automáticos |
| Aldolasa | 1 | Plantilla de captura sin rangos automáticos |
| Citología de moco nasal | 5 | Plantilla de captura sin rangos automáticos |
| Mycoplasma y Ureaplasma | 4 | Plantilla de captura sin rangos automáticos |
| Electroforésis de Hemoglobina | 6 | Plantilla de captura sin rangos automáticos |
| Quantiferon TB Gold Plus | 5 | Plantilla de captura sin rangos automáticos |
| Espermatobioscopia Directa | 19 | Plantilla de captura sin rangos automáticos |
| Cultivos Varios | 4 | Plantilla de captura sin rangos automáticos |

Las plantillas son estructuras de captura: no certifican el método de Hematos. IgD conserva un campo de unidad/método para transcribir el informe de referencia, sin imponer una unidad desconocida. Los prenupciales se registran por persona: no se mezclan resultados de dos pacientes en una orden. Las sensibilidades de cultivos se capturan mediante el módulo de antibiograma existente cuando proceda. Gasometría exige indicar el origen arterial/venoso; su oxigenación no se interpreta como intercambiable. Los hallazgos cualitativos y los campos condicionales solo se informan cuando corresponden a lo realmente realizado.

## Pendientes que requieren definición local

- **Citoquímico:** Falta identificar el líquido (LCR, pleural, ascítico, sinovial u otro); no asignar un panel o muestra por suposición.
- **Electroforesis de proteínas:** El registro reúne suero (68) y orina (50). Deben distinguirse las variantes y sus unidades antes de publicar un panel.
- **Tamiz Neonatal Básico:** El código 1779 coincide con Orthin, pero falta confirmar proveedor/panel vigente y unidades del informe neonatal; no usar referencias de adultos.
- **Tamiz Neonatal Ampliado:** El código 1782 coincide con el panel completo de Orthin, distinto de 4850. Falta confirmar panel contratado e informe vigente antes de cargar determinaciones.

La coincidencia de los códigos neonatales con Orthin es una pista de identificación, no prueba del proveedor contratado. El enlace del PDF de catálogo encontrado en el índice de búsqueda devolvió 404 al descargarlo; se conserva como referencia documental, no como confirmación de vigencia contractual.

## Propuestas de tiempos, no publicadas

Estas cifras son propuestas operativas para revisar, no tiempos medidos ni compromisos de Hematos. Por ello no se escribieron en `analysis.processing_time_hours`. Salvo indicación expresa, se cuentan desde la recepción completa y aceptada de las muestras. Deben definirse días naturales/hábiles, horarios de corte, transporte y calendario de referencia antes de publicarse.

| Estudio | Propuesta (horas) | Condición |
|---|---:|---|
| Citoquímico | 4 | Propuesta para estudio básico tras recepción; depende del líquido y pruebas solicitadas. |
| Complemento Hemolítico al 50% | 120 | Propuesta de reserva operativa; depende de envío, estabilidad y calendario del laboratorio de referencia. |
| Coproparasitoscopico 3 | 24 | Propuesta desde recepción de la tercera muestra; COPRO local ya registra 24 h. |
| Electrolitos En Orina | 24 | Propuesta desde recepción completa; no incluye las 24 h de recolección cuando proceda. |
| Electrolitos Séricos 3 | 4 | Propuesta de servicio para química rutinaria, sujeta a capacidad local. |
| Electrolitos Séricos 4 | 4 | Propuesta de servicio para química rutinaria, sujeta a capacidad local. |
| Electrolitos Séricos 5 | 4 | Propuesta de servicio para química rutinaria, sujeta a capacidad local. |
| Gasometría Arterial o venosa | 1 | Meta de liberación; la muestra exige análisis inmediato. No representa estabilidad ni espera permitida. |
| Papanicolaou | 168 | Propuesta de planificación de siete días naturales, por confirmar con citopatología. |
| Prueba de Tolerancia a la Glucosa | 4 | Propuesta desde última muestra; no incluye la curva de dos horas. |
| T-Uptake | 24 | Propuesta coherente con derivados tiroideos locales; confirmar método y calendario. |
| T4 Yodo | 24 | Propuesta coherente con derivados tiroideos locales; confirmar método y calendario. |

Además, PCR ya tenía un tiempo de 0 horas. No se cambió porque no era uno de los 12 campos nulos; debe revisarse si el sistema lo presenta como entrega inmediata.

## Evidencia y auditoría

- Operación: `hematos_catalog_completion_20261206_v1`.
- Auditoría: `bc3897b6-4202-4857-bd0b-12d761bd3980` en `system_audit_logs`.
- Huella del plan aplicado: `0b20901b29280d668004d428a5f81fe99852a3fa184251a882c55b07ec32192f`.
- El registro guarda el plan, las fuentes y el estado anterior/posterior de los estudios afectados. No contiene datos de pacientes.
- Cinco pruebas aprobadas, incluidas integración con PostgreSQL desechable, conservación de datos, idempotencia, rechazo de planes desactualizados y reversión completa ante un error de inserción. Análisis estático aprobado para los dos archivos de implementación.

## Operación del script

```bash
node server/scripts/completeHematosCatalog.js --report=/tmp/hematos-completion-preview.json
node server/scripts/completeHematosCatalog.js --apply --expect=<huella_de_la_vista_previa>
```

El script resuelve Hematos desde la base maestra. La vista previa es de solo lectura; aplicar requiere una huella vigente y utiliza bloqueo, transacción y verificación antes de confirmar. Una operación ya aplicada se reconoce sin duplicar parámetros. Si se editó después un estudio afectado, rechaza reaplicar para proteger el cambio posterior. No debe modificarse esta versión para añadir nuevos cambios: se necesita una operación nueva.

## Fuentes consultadas

- [preparation](https://medlineplus.gov/spanish/pruebas-de-laboratorio/como-prepararse-para-una-prueba-de-laboratorio/)
- [blood](https://www.medlineplus.gov/spanish/ency/article/003642.htm)
- [hepatitis](https://www.medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-hepatitis/)
- [stool](https://medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-huevos-y-parasitos/)
- [semen](https://iris.who.int/bitstream/handle/10665/343208/9789240030787-eng.pdf)
- [pap](https://www.medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-papanicolaou/)
- [gastrin](https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=8512)
- [gas](https://www.medlineplus.gov/spanish/ency/article/003855.htm)
- [ck](https://medlineplus.gov/spanish/pruebas-de-laboratorio/creatina-cinasa/)
- [glucose](https://www.niddk.nih.gov/health-information/informacion-de-la-salud/diabetes/informacion-general/pruebas-diagnostico)
- [pregnancy](https://medlineplus.gov/spanish/pruebas-de-laboratorio/prueba-de-embarazo/)
- [qft](https://ltd.aruplab.com/Tests/Pub/3017554)
- [coombs](https://www.mayocliniclabs.com/test-catalog/pod/MayoTestCatalog-Rochester-LaboratoryReferenceEdition-SortedByTestName-duplex.pdf)
- [orthin](https://orthinlab.com.mx/wp-content/uploads/2025/04/Catalogo_servicios_Orthinlab.pdf)
- [tamiz](https://orthinlab.com.mx/areas/tamiz-neonatal/)
- [electrophoresis](https://medlineplus.gov/spanish/ency/article/003540.htm)
- [aldolase](https://www.mayocliniclabs.com/test-catalog/overview/606872/aldolase-serum)
- [uptake](https://www.crlcorp.com/tests/t3-uptake)
- [gasSpecimen](https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=39421)
