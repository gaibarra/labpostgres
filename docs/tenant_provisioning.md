# Crear un tenant con el catálogo maestro de Hematos

## 1. Estrategia

Cada nuevo laboratorio recibe una copia independiente del catálogo vigente del tenant registrado con slug `hematos`. Su base se resuelve desde `master.tenants.db_name`; no se deduce del nombre visible ni se clona la base completa.

La lectura de Hematos usa una transacción PostgreSQL de solo lectura y una instantánea consistente. Los cambios posteriores en Hematos afectan a las siguientes altas, pero no se sincronizan con los tenants ya creados.

Se copian exclusivamente estas tablas:

| Tabla | Datos conservados |
|---|---|
| `analysis` | Claves, nombres, categorías, precios base, estado activo y metadatos de muestra/proceso |
| `analysis_parameters` | Parámetros, unidades, decimales y orden |
| `analysis_reference_ranges` | Límites, edad, sexo, texto, notas, unidades y método |
| `analysis_packages` | Nombres, descripciones y precios de paquetes |
| `analysis_package_items` | Composición y posiciones originales de los componentes |

Se generan UUID nuevos y se remapean las relaciones. Las fechas de creación usan los valores por defecto del destino. No se copian pacientes, órdenes, resultados, usuarios, configuración, movimientos financieros ni precios negociados por referente. El catálogo de antibióticos mantiene su inicialización independiente.

Los seeders `seedDefaultStudies.js` y `seedSingleParameterStudies.js` quedan como herramientas históricas: el aprovisionamiento ya no los ejecuta. Tampoco genera perfiles adicionales, rellena metadatos ni recalcula rangos clínicos después de copiar Hematos.

### Compatibilidad con los cinco vínculos históricos

La carga mantiene una excepción para cinco vínculos históricos que fueron aprobados para omisión. Tras la reparación del catálogo de Hematos ya no se omiten componentes; la excepción solo sirve para esos IDs si se restaura una versión antigua del origen:

| Paquete | Posiciones originales omitidas |
|---|---|
| Perfil Geriátrico | 3 y 10 |
| Perfil Lipídico | 3 y 4 |
| Perfil Preoperatorio | 3 |

La lista aprobada de IDs de componente y de análisis inexistente está en `HEMATOS_OMITTED_COMPONENTS`, en `server/services/tenantCatalog.js`. Se aplica solo al origen `hematos` y solo mientras esos análisis sigan faltando. Si un vínculo se repara, vuelve a copiarse. Otros vínculos rotos detienen el alta. Hematos no se modifica y no se renumeran las posiciones restantes.

Cada copia registra los componentes omitidos, conteos de origen y destino, tenant fuente y huella SHA-256 en `_tenant_catalog_bootstrap.provenance` y en el evento `provisioned` de la base maestra.

## 2. Requisitos

- Node.js 20 y dependencias del backend instaladas.
- Base maestra con `sql/20251001_create_tenant_master_schema.sql` aplicado.
- Tenant `hematos` registrado, activo y accesible.
- Variables `MASTER_PGHOST`, `MASTER_PGPORT`, `MASTER_PGUSER`, `MASTER_PGPASSWORD`, `MASTER_PGDATABASE` para la maestra; admiten respaldo en `PG*`, con base maestra por defecto `lab_master`.
- Variables `TENANT_PGHOST`, `TENANT_PGPORT`, `TENANT_PGUSER`, `TENANT_PGPASSWORD` para las bases de laboratorios, con respaldo en `PG*`.
- El rol de tenants necesita `CREATEDB` y lectura del catálogo de Hematos. Para crear la base se conecta a `TENANT_ADMIN_DATABASE` (por defecto `postgres`).

Este script utiliza las variables `PG*`, `MASTER_PG*` y `TENANT_PG*`; no usa `DATABASE_URL` para resolver esas conexiones.

## 3. Crear el laboratorio

Desde la raíz del repositorio, reemplazando los valores de ejemplo:

```bash
node server/scripts/provisionTenant.js --slug=milab --email=admin@example.com --password='CAMBIAR_PASSWORD' --plan=standard
```

También existe `npm --prefix server run provision:tenant -- ...`.

Se admiten `--verify=1` y `--autofix=1` (valores predeterminados) para las verificaciones generales y los permisos. No desactivan la integridad de la copia ni habilitan modificaciones automáticas del catálogo clínico.

El slug y la base `lab_<slug>` deben ser nuevos. Se rechazan tenants registrados y bases preexistentes, incluso si están vacías; nunca se sobrescribe Hematos ni se usa este comando para actualizar laboratorios existentes.

## 4. Secuencia del aprovisionamiento

1. Comprobar que el destino no esté registrado.
2. Resolver Hematos en la maestra, leer su catálogo y aplicar las cinco omisiones aprobadas. Validar las relaciones restantes antes de crear la base destino.
3. Crear la base nueva y ejecutar en orden `server/scripts/migrations/*.sql` y `sql/tenant_migrations/*.sql`. Un fallo de migración detiene el proceso.
4. Copiar las cinco tablas en una transacción sobre una única conexión. Comprobar que el destino esté vacío, insertar con UUID nuevos, verificar conteos y registrar la procedencia.
5. Completar las estructuras operativas y verificaciones generales del nuevo laboratorio, conservando el catálogo copiado.
6. Registrar el tenant activo, su administrador inicial, la versión de migraciones y el evento de provisión en la maestra.

Un error durante la copia revierte todas sus inserciones. No existe una transacción global que incluya `CREATE DATABASE`: un fallo posterior a crear la base puede dejar una base parcial sin registrar. El script no la elimina ni reintenta sobre ella automáticamente; debe revisarse antes de una recuperación operativa.

## 5. Verificar el catálogo cargado

Con las credenciales del servidor de tenants:

```bash
psql -d lab_milab -c 'SELECT copied_at, provenance FROM _tenant_catalog_bootstrap;'
psql -d lab_milab -c 'SELECT count(*) FROM analysis;'
psql -d lab_milab -c 'SELECT count(*) FROM analysis_parameters;'
psql -d lab_milab -c 'SELECT count(*) FROM analysis_reference_ranges;'
psql -d lab_milab -c 'SELECT count(*) FROM analysis_packages;'
psql -d lab_milab -c 'SELECT count(*) FROM analysis_package_items;'
node server/tools/verify-new-tenant.js --slug=milab
```

Los conteos esperados se toman de la instantánea de cada carga, no de números fijos. `provenance.omitted` explica la diferencia de componentes entre origen y destino. El verificador general es complementario; la comparación de conteos y relaciones se realiza durante la copia.

## 6. Pruebas

Las pruebas unitarias están en `server/tests/tenantCatalog.test.js`. Las pruebas de integración son optativas y solo aceptan un clúster desechable cuyo socket esté bajo `/tmp/labg40-catalog-pg.*`:

```bash
CATALOG_TEST_PGHOST=/tmp/labg40-catalog-pg.XXXXXX CATALOG_TEST_PGPORT=55467 \
  npm --prefix server test -- tests/tenantCatalog.test.js
```

Verifican remapeo, conservación de datos y orden, omisiones aprobadas, exclusión de datos operativos, rollback, rechazo de destinos existentes y provisión completa. No se conectan a las bases configuradas en `.env`.

## Protección de estudios utilizados por paquetes

La migración `021_protect_packaged_analysis.sql` agrega una clave foránea condicional desde `analysis_package_items.analysis_ref_id` a `analysis.id`, con `ON DELETE RESTRICT`. La columna se calcula únicamente para componentes de tipo `analysis`; los componentes de tipo `package` conservan su comportamiento.

La protección opera en PostgreSQL, incluso ante borrados directos o solicitudes concurrentes. `DELETE /api/analysis/:id` devuelve HTTP 409 con código `ANALYSIS_IN_PACKAGE`, un mensaje legible y los paquetes que utilizan el estudio. El estudio podrá eliminarse cuando ya no pertenezca a ningún paquete. La migración bloquea además nuevos vínculos a estudios inexistentes.

La restricción se crea inicialmente como `NOT VALID` para permitir reparar vínculos huérfanos históricos; esto no desactiva la protección de escrituras ni de borrados. Se valida completamente cuando no quedan huérfanos. La versión equivalente para instalaciones individuales está en `sql/20261206_protect_packaged_analysis.sql`.

## Reparación de Hematos

`node server/scripts/repairHematosCatalog.js` muestra la vista previa. Con `--apply`, realiza una transacción que:

- Reasigna albúmina y HDL del geriátrico a los estudios existentes.
- Consolida el paquete lipídico en el estudio existente «Perfil de Lípidos».
- Reasigna TP del preoperatorio y retira del paquete el INR separado, conservando su estudio.
- Completa el LDL vacío copiando el parámetro y rangos ya configurados en «Perfil de Lípidos».
- Configura dos decimales para el INR incluido en TP y explicita su muestra como plasma citratado.

No elimina estudios ni modifica órdenes o resultados. Guarda el estado anterior y posterior en `system_audit_logs` con acción `hematos_catalog_repair_20261206`. El script verifica el estado esperado antes de escribir y reconoce una ejecución ya aplicada. No incorpora nuevas fórmulas automáticas ni inventa intervalos de referencia.

## 7. Primeros pasos prácticos (API)
Suponiendo que ya iniciaste la API local y obtuviste un token JWT para el admin del tenant.

Crear un paciente (POST /api/patients):
```bash
curl -X POST http://localhost:4100/api/patients \
   -H "Authorization: Bearer <TOKEN>" \
   -H 'Content-Type: application/json' \
   -d '{"first_name":"Juan","last_name":"Pérez","date_of_birth":"1985-04-10","sex":"M"}'
```

Listar pacientes recientes:
```bash
curl -H "Authorization: Bearer <TOKEN>" http://localhost:4100/api/patients
```

Obtener folio siguiente de orden (GET /api/work-orders/next-folio):
```bash
curl -H "Authorization: Bearer <TOKEN>" http://localhost:4100/api/work-orders/next-folio
```

Crear orden de trabajo mínima (POST /api/work-orders):
```bash
curl -X POST http://localhost:4100/api/work-orders \
   -H "Authorization: Bearer <TOKEN>" \
   -H 'Content-Type: application/json' \
   -d '{"patient_id":"<PATIENT_UUID>","notes":"Toma ayunas"}'
```

Agregar ítem (si existe catálogo "analysis") (POST /api/work-orders/:id/items):
```bash
curl -X POST http://localhost:4100/api/work-orders/<ORDER_ID>/items \
   -H "Authorization: Bearer <TOKEN>" \
   -H 'Content-Type: application/json' \
   -d '{"analysis_id":"<ANALYSIS_UUID>"}'
```

Publicar resultados (ejemplo conceptual):
```bash
# PATCH orden a published (si endpoint disponible)
curl -X PATCH http://localhost:4100/api/work-orders/<ORDER_ID> \
   -H "Authorization: Bearer <TOKEN>" -H 'Content-Type: application/json' \
   -d '{"status":"published"}'
```

---
## 8. Ejemplos SQL directos (opcional)
Insertar un paciente directo en SQL:
```sql
INSERT INTO patients(first_name,last_name,date_of_birth,sex) VALUES('Ana','López','1992-11-05','F') RETURNING id;
```

Crear una orden asociada:
```sql
INSERT INTO work_orders(patient_id, priority, notes) VALUES('<PATIENT_UUID>', 'normal', 'Ayuno 8h') RETURNING id;
```

Agregar un item (si ya existe registro en analysis):
```sql
INSERT INTO work_order_items(work_order_id, analysis_id) VALUES('<ORDER_UUID>','<ANALYSIS_UUID>');
```

Listar órdenes con paciente:
```sql
SELECT wo.id, wo.status, p.full_name
FROM work_orders wo JOIN patients p ON p.id = wo.patient_id
ORDER BY wo.created_at DESC LIMIT 20;
```

---


## Portal del propietario

Con `PLATFORM_ENABLED=1`, el CLI delega al servicio compartido con `/propietario`.
Acepta `--city=<UUID>`; si se omite, utiliza Mérida. Requiere las migraciones del
portal y el rol exclusivo `PROVISION_PGUSER`. El tenant se crea en preparación,
sin iniciar el período gratuito. Se recomienda omitir `--password` y generar
la invitación desde el portal. El camino anterior se conserva cuando el portal
no está habilitado. Consulta [operación y despliegue](owner_platform.md).
