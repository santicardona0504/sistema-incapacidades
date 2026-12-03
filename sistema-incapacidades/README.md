# Sistema de gestión de incapacidades

Proyecto académico Full Stack para registrar y seguir incapacidades médicas y licencias de maternidad/paternidad: recepción, transcripción, radicación, cobro, pago, conciliación y reportes.

## Estado actual

**Etapas 1 a 6 completadas.**

- Etapa 1: base de datos PostgreSQL, Prisma, autenticación JWT y RBAC.
- Etapa 2: usuarios, roles, permisos, empleados y entidades EPS/ARL.
- Etapa 3: incapacidades, radicaciones, rechazos, documentos e historial de estados.
- Etapa 4: cobros vinculados a radicación, pagos parciales, conciliaciones, alertas, reportes CSV, dashboard y auditoría.
- Etapa 5: frontend React/Vite con autenticación, guards por permiso, dashboard con Recharts y pantallas para todos los módulos.
- Etapa 6: pruebas `node:test` + `fetch`, endurecimiento de seguridad, documentación y verificación final.

El sistema funciona de extremo a extremo con datos registrados manualmente y el frontend se comunica con la API mediante cookies `httpOnly`. No se crean usuarios, empleados ni registros operativos de forma automática al iniciar, migrar o sembrar la base de datos.

## Requisitos previos

- Node.js 18 o superior (se probó con Node 24).
- npm 11 o superior.
- Docker Engine y Docker Compose.
- Git.
- Postman (opcional, para probar la API).

## Estructura de carpetas

```text
sistema-incapacidades/
  frontend/
    src/
      api/           # cliente Axios y manejo de errores
      components/    # layout y componentes comunes
      context/       # autenticación y notificaciones
      guards/        # sesión y permisos
      pages/         # dashboard y pantallas por módulo
      services/      # servicios REST por dominio
      utils/         # formato, constantes y query params
    index.html
    vite.config.js
    package.json
  backend/
    prisma/
      schema.prisma
      migrations/
      seed.js             # solo catálogos base (roles y permisos)
      catalogos.js        # siembra aditiva de catálogos
      crear-admin.js      # bootstrap del primer administrador
      desactivar-usuarios.js
      seed-datos-prueba.js # deshabilitado salvo autorización explícita
    src/
      config/
      modules/
        auth/ roles/ usuarios/ empleados/ entidades/
        incapacidades/ radicaciones/ documentos/ historial/
        cobros/ pagos/ conciliaciones/ alertas/
        reportes/ dashboard/ auditoria/ health/
      middlewares/
      utils/
    tests/
      utils.test.js
      api.integration.test.js
    storage/
      documentos/
    .env.example
    package.json
  database/
    compose.yaml
    .env.example
  README.md
  .gitignore
```

## Modelo entidad-relación

```mermaid
erDiagram
    ROL ||--o{ USUARIO : tiene
    ROL ||--o{ ROL_PERMISO : posee
    PERMISO ||--o{ ROL_PERMISO : asignado_a

    EMPLEADO ||--o{ INCAPACIDAD : tiene
    ENTIDAD_SALUD ||--o{ INCAPACIDAD : responsable
    USUARIO ||--o{ INCAPACIDAD : registra
    INCAPACIDAD ||--o{ DOCUMENTO : adjunta
    INCAPACIDAD ||--o{ RADICACION : tramita
    INCAPACIDAD ||--o{ HISTORIAL_ESTADO : registra
    INCAPACIDAD ||--o{ RECHAZO : sufre
    INCAPACIDAD ||--o{ COBRO : genera
    INCAPACIDAD ||--o{ ALERTA : produce

    RADICACION ||--o{ COBRO : vincula
    RADICACION ||--o{ RECHAZO : motiva
    RECHAZO ||--o{ DOCUMENTO : soporta
    COBRO ||--o{ GESTION_COBRO : seguimiento_semanal
    COBRO ||--o{ PAGO : recibe
    PAGO ||--o| DOCUMENTO : soporte
    CONCILIACION ||--o{ DETALLE_CONCILIACION : contiene
    PAGO ||--o{ DETALLE_CONCILIACION : conciliado_en
    USUARIO ||--o{ BITACORA_AUDITORIA : ejecuta
```

Relaciones principales:

- Un `Rol` tiene muchos `Usuario` y muchos `Permiso` a través de `RolPermiso`.
- Un `Empleado` tiene muchas `Incapacidad`; una `Incapacidad` pertenece a una EPS o ARL.
- Cada `Incapacidad` acumula documentos, radicaciones, rechazos, cobros, alertas e historial de estados; el historial nunca se sobrescribe.
- Un `Cobro` pertenece a una `Incapacidad` y se vincula explícitamente a una sola `Radicacion` mediante `radicacion_id` (obligatoria, `ON DELETE RESTRICT`). No se asume automáticamente la radicación más reciente.
- Un `Cobro` puede tener varias gestiones de seguimiento y varios pagos parciales. El saldo se calcula como `valorReconocido - suma(pagos)`.
- Una `Conciliacion` agrupa pagos mediante `DetalleConciliacion`, con unicidad por conciliación y pago.
- `Alerta` tiene unicidad por `(incapacidad, umbral)` para no duplicar avisos de 90/120/150/180 días, calculados desde `fechaInicio`.
- `BitacoraAuditoria` registra operaciones importantes con usuario, entidad afectada y datos en JSON.

Decisiones acordadas:

- Estado inicial: `REGISTRADA`.
- Flujo: `REGISTRADA → TRANSCRITA → COBRADA → PAGADA`.
- Un rechazo permite corregir y generar una nueva transcripción; el historial conserva todos los cambios.
- La transición a `TRANSCRITA` solo se produce al crear una radicación; `COBRADA` se alcanza al crear un cobro y `PAGADA` cuando el saldo del cobro queda en cero.
- Todo cobro exige una radicación existente y perteneciente a la misma incapacidad. La UI permite elegir explícitamente entre las radicaciones de la incapacidad; no se selecciona automáticamente la más reciente.
- Los pagos son parciales o totales; se rechaza un pago mayor al saldo pendiente y se impide duplicar el mismo soporte de pago.
- Las conciliaciones se muestran como `Pendiente de revisión` (`EN_REVISION`), `Conciliada` (`VALIDADA` sin diferencias) o `Con diferencias` (`VALIDADA` con diferencias).
- Las alertas se calculan por días transcurridos desde `fechaInicio` de cada incapacidad: 90, 120, 150 y 180 días; no se acumulan días entre empleados.
- Autenticación implementada: JWT en cookie `httpOnly` con contraseñas `bcrypt`.
- Arranque sin datos de demostración: `npm run seed` solo asegura catálogos (roles y permisos) de forma aditiva; `npm run crear:admin` crea el primer administrador con contraseña aleatoria y `npm run desactivar:usuarios` retira credenciales de cuentas específicas sin borrarlas. `npm run seed:demo` está deshabilitado y solo se habilita con `PERMITIR_DATOS_DEMO=1` en un entorno aislado.
- Documentos privados: PDF/JPG/PNG hasta `MAX_FILE_SIZE_MB`, guardados con nombre UUID en `backend/storage/documentos`, validados por firma real del archivo y servidos solo por endpoints autorizados.
- Reportes en CSV compatible con Excel (BOM UTF-8), también disponibles en JSON.

## Configuración

### 1. Variables de entorno

Desde `sistema-incapacidades/`:

```powershell
Copy-Item database\.env.example database\.env
Copy-Item backend\.env.example backend\.env
```

Edita ambos archivos. Los valores incluidos en los ejemplos son solo marcadores de posición; no uses esos secretos en entornos reales.

`database/.env`:

```env
POSTGRES_DB=incapacidades
POSTGRES_USER=incapacidades_user
POSTGRES_PASSWORD=reemplazar_contrasena_de_desarrollo
POSTGRES_PORT=5432
```

`backend/.env`: la URL debe usar el mismo usuario y contraseña:

```env
DATABASE_URL="postgresql://incapacidades_user:reemplazar_contrasena_de_desarrollo@localhost:5432/incapacidades?schema=public"
JWT_SECRET=un_valor_aleatorio_largo_y_unico
JWT_EXPIRES_IN=8h
JWT_COOKIE_NAME=incapacidades_token
DOCUMENT_STORAGE_PATH=storage/documentos
MAX_FILE_SIZE_MB=10
```

Si la contraseña contiene caracteres especiales, codifícalos en la URL (por ejemplo `@` como `%40`).

### 2. Iniciar PostgreSQL

```powershell
docker compose --env-file database\.env -f database\compose.yaml up -d
```

Verificar:

```powershell
docker compose --env-file database\.env -f database\compose.yaml ps
```

El contenedor usa `postgres:16-alpine`, expone el puerto `5432` y guarda los datos en el volumen persistente `postgres_data`.

Para detenerlo sin borrar datos:

```powershell
docker compose --env-file database\.env -f database\compose.yaml down
```

### 3. Instalar dependencias del backend

```powershell
cd backend
npm install
```

### 4. Validar y aplicar el esquema

```powershell
npx prisma validate
npx prisma migrate deploy
npx prisma generate
```

`migrate deploy` crea la base de datos y aplica las tres migraciones versionadas sin ejecutar seeds. Para desarrollo con cambios de esquema usa `npx prisma migrate dev --name <cambio>`; ya no hay hook `prisma.seed`, por lo que tampoco en ese caso se generan datos automáticamente. En una copia ya migrada usa `npx prisma migrate status` para confirmar que no hay cambios pendientes.

### 5. Cargar solo los catálogos base

```powershell
npm run seed
```

El seed es idempotente y **no borra usuarios, roles ni permisos**; **no crea usuarios, empleados, entidades ni registros operativos**. Asegura 6 roles, 34 permisos y sincroniza `roles_permisos` de los seis roles del sistema a la matriz `PERMISOS_POR_ROL` (agrega faltantes y retira asignaciones que no corresponden; las asignaciones hechas desde la interfaz que salgan de la matriz se reaplican; los roles adicionales no se tocan).

`npm run seed:demo` está deshabilitado: solo se ejecuta de forma explícita con `PERMITIR_DATOS_DEMO=1` y no debe usarse en la base de trabajo.

### 5b. Crear el primer administrador

```powershell
$env:ADMIN_NOMBRE = 'Administrador'
$env:ADMIN_CORREO = 'administrador@incapacidades.local'
npm run crear:admin
```

Si no defines `ADMIN_PASSWORD`, el script genera una contraseña aleatoria y la muestra **una sola vez**; guárdala y cámbiala desde Usuarios tras iniciar sesión. El script falla si el correo ya existe, por lo que nunca sobrescribe un usuario. Para retirar credenciales de cuentas específicas sin borrarlas:

```powershell
$env:CORREOS_A_DESACTIVAR = 'correo1@dominio,correo2@dominio'
$env:CONFIRMAR = '1'
npm run desactivar:usuarios
```

La desactivación pone `activo=false` y sustituye el hash de contraseña por uno aleatorio; conserva todas las relaciones, el historial y la auditoría.

### 6. Iniciar el backend

```powershell
npm run dev
```

Deberías ver:

```text
Backend escuchando en http://localhost:4000
```

### 7. Instalar y ejecutar el frontend

En otra terminal, desde `sistema-incapacidades/`:

```powershell
cd frontend
npm install
npm run dev
```

Vite queda disponible en `http://localhost:5173` y redirige `/api` al backend en `http://localhost:4000` mediante `frontend/vite.config.js`. Para generar la versión de producción:

```powershell
npm run build
```

El resultado se escribe en `frontend/dist`.

## Verificación rápida

Abre `http://localhost:5173` e inicia sesión con el correo y la contraseña generados en el paso 5b. Si la base está vacía, el dashboard muestra «No hay información registrada» y los listados y reportes aparecen sin filas. Para comprobar solo la API, abre `http://localhost:4000/api/health` o ejecuta:

```powershell
curl http://localhost:4000/api/health
```

Respuesta esperada:

```json
{
  "ok": true,
  "message": "Servicio disponible",
  "data": {
    "servicio": "backend",
    "baseDeDatos": "conectada",
    "latenciaMs": 1
  }
}
```

También puedes inspeccionar la base con:

```powershell
npx prisma studio
```

## Cómo empezar a registrar información propia

1. Inicia sesión con el administrador creado en el paso 5b.
2. En **Entidades EPS/ARL** registra las EPS y ARL que uses (botón *Nuevo* → NIT, nombre y tipo → *Guardar*).
3. En **Usuarios** crea una cuenta por persona, asigna uno de los seis roles existentes y entrega la contraseña por un canal seguro.
4. En **Roles y permisos** ajusta, si hace falta, los permisos de cada rol. No es necesario crear roles nuevos.
5. En **Empleados** registra cada persona (identificación, nombres, apellidos, cargo y área).
6. En **Incapacidades** registra cada caso usando el empleado y la entidad creados; el sistema genera el código y el historial inicial.
7. Sube los soportes en **Documentos**, transcribe en **Radicaciones** y continúa con **Cobros**, **Pagos** y **Conciliaciones**.
8. Consulta **Dashboard** y **Reportes**: solo muestran lo registrado; cuando no hay datos se indica explícitamente.

Todos los formularios validan los datos antes de guardar y ofrecen *Guardar*, *Editar*, *Limpiar* y *Cancelar*. Los selectores se llenan con los registros creados por ti, recorriendo la paginación de la API (máximo 100 por página).

**Cuentas de demostración:** las seis cuentas `@incapacidades.test` que existían en la base de trabajo fueron desactivadas y su contraseña compartida fue rotada; ya no pueden iniciar sesión, pero sus registros e historial se conservan. El frontend tampoco muestra credenciales de prueba.

## API de la Etapa 2

Todas las rutas, excepto `/api/auth/login` y `/api/health`, requieren la cookie `incapacidades_token`.

| Método | Ruta | Permiso requerido |
| --- | --- | --- |
| POST | `/api/auth/login` | público, máximo 10 intentos por 15 minutos |
| GET | `/api/auth/me` | autenticado |
| POST | `/api/auth/logout` | autenticado u opcional |
| GET | `/api/roles` | `ROLES_VER` |
| GET | `/api/roles/:id` | `ROLES_VER` |
| GET | `/api/permisos` | `PERMISOS_VER` |
| PATCH | `/api/roles/:id/permisos` | `PERMISOS_ASIGNAR` |
| GET | `/api/usuarios` | `USUARIOS_VER` |
| GET | `/api/usuarios/:id` | `USUARIOS_VER` |
| POST | `/api/usuarios` | `USUARIOS_CREAR` |
| PATCH | `/api/usuarios/:id` | `USUARIOS_EDITAR` |
| DELETE | `/api/usuarios/:id` | `USUARIOS_DESACTIVAR` |
| GET | `/api/empleados` | `EMPLEADOS_VER` |
| GET | `/api/empleados/:id` | `EMPLEADOS_VER` |
| GET | `/api/empleados/:id/incapacidades` | `EMPLEADOS_VER` o `INCAPACIDADES_VER` |
| POST | `/api/empleados` | `EMPLEADOS_CREAR` |
| PATCH | `/api/empleados/:id` | `EMPLEADOS_EDITAR` |
| PATCH | `/api/empleados/:id/estado` | `EMPLEADOS_DESACTIVAR` |
| GET | `/api/entidades` | `ENTIDADES_VER` |
| GET | `/api/entidades/:id` | `ENTIDADES_VER` |
| POST | `/api/entidades` | `ENTIDADES_CREAR` |
| PATCH | `/api/entidades/:id` | `ENTIDADES_EDITAR` |
| PATCH | `/api/entidades/:id/estado` | `ENTIDADES_DESACTIVAR` |

Ejemplo de login:

```powershell
$body = @{ correo = 'administrador@incapacidades.local'; password = 'LA_CONTRASEÑA_GENERADA' } | ConvertTo-Json
Invoke-RestMethod -Method POST -Uri 'http://localhost:4000/api/auth/login' -ContentType 'application/json' -Body $body -UseBasicParsing
```

En Postman habilita el manejo de cookies; la respuesta de login establece una cookie `httpOnly` que debes enviar en las siguientes peticiones.

## API de la Etapa 3

Todas las rutas requieren autenticación y el permiso indicado.

| Método | Ruta | Permiso requerido |
| --- | --- | --- |
| GET | `/api/incapacidades` | `INCAPACIDADES_VER` |
| POST | `/api/incapacidades` | `INCAPACIDADES_CREAR` |
| GET | `/api/incapacidades/:id` | `INCAPACIDADES_VER` |
| PATCH | `/api/incapacidades/:id` | `INCAPACIDADES_EDITAR` |
| PATCH | `/api/incapacidades/:id/estado` | `INCAPACIDADES_EDITAR` |
| GET | `/api/incapacidades/:id/historial` | `HISTORIAL_VER` |
| GET | `/api/incapacidades/:id/rechazos` | `INCAPACIDADES_VER` |
| POST | `/api/incapacidades/:id/rechazos` | `INCAPACIDADES_EDITAR` |
| PATCH | `/api/incapacidades/rechazos/:id` | `INCAPACIDADES_EDITAR` |
| GET | `/api/radicaciones` | `RADICACIONES_VER` |
| GET | `/api/radicaciones/:id` | `RADICACIONES_VER` |
| POST | `/api/radicaciones/incapacidad/:incapacidadId` | `RADICACIONES_CREAR` |
| GET | `/api/historial` | `HISTORIAL_VER` |
| GET | `/api/documentos` | `DOCUMENTOS_VER` |
| GET | `/api/documentos/:id` | `DOCUMENTOS_VER` |
| POST | `/api/documentos/incapacidad/:incapacidadId` | `DOCUMENTOS_SUBIR` |
| GET | `/api/documentos/:id/descargar` | `DOCUMENTOS_DESCARGAR` |

Ejemplo de alta:

```json
{
  "empleadoId": 1,
  "entidadId": 1,
  "tipo": "INCAPACIDAD_TEMPORAL",
  "origen": "COMUN",
  "fechaInicio": "2026-01-05",
  "fechaFin": "2026-01-12",
  "fechaRecepcion": "2026-01-04",
  "observaciones": "Certificado recibido"
}
```

El backend genera el código `INC-YYYY-####`, calcula `dias` de forma inclusiva, deja el estado en `REGISTRADA` y crea el primer registro del historial.

Ejemplo de radicación:

```json
{
  "fechaTranscripcion": "2026-01-06",
  "numeroRadicado": "RAD-2026-0001",
  "responsable": "Gestión Humana"
}
```

La carga de documentos usa `multipart/form-data` con el campo `archivo` y el campo `tipo`, uno de `CERTIFICADO`, `SOPORTE`, `RADICACION`, `CORRECCION`, `SOPORTE_PAGO` u `OTRO`. El campo `rechazoId` es opcional. La respuesta no expone la ruta física; para obtener el archivo usa `GET /api/documentos/:id/descargar`.

Transiciones válidas: `REGISTRADA → TRANSCRITA → COBRADA → PAGADA` y `TRANSCRITA|COBRADA → RECHAZADA → TRANSCRITA`. Cualquier otro cambio responde `400`.

## API de la Etapa 4

Todas las rutas requieren autenticación y el permiso indicado. Los listados devuelven `{ datos, total, pagina, limite, totalPaginas }` dentro de `data`.

### Cobros y pagos

| Método | Ruta | Permiso requerido |
| --- | --- | --- |
| GET | `/api/cobros/incapacidad/:incapacidadId/radicaciones` | `COBROS_VER` |
| GET | `/api/cobros/pendientes` | `COBROS_VER` |
| GET | `/api/cobros` | `COBROS_VER` |
| POST | `/api/cobros` | `COBROS_CREAR` |
| GET | `/api/cobros/:id/gestiones` | `COBROS_VER` |
| POST | `/api/cobros/:id/gestiones` | `COBROS_CREAR` |
| GET | `/api/cobros/:id` | `COBROS_VER` |
| PATCH | `/api/cobros/:id` | `COBROS_CREAR` |
| GET | `/api/pagos/pendientes` | `PAGOS_VER` |
| GET | `/api/pagos` | `PAGOS_VER` |
| POST | `/api/pagos` | `PAGOS_CREAR` |
| PATCH | `/api/pagos/:id/soporte` | `PAGOS_CREAR` |
| GET | `/api/pagos/:id` | `PAGOS_VER` |

Ejemplo de cobro; `radicacionId` es obligatorio y debe pertenecer a `incapacidadId`:

```json
{
  "incapacidadId": 8,
  "radicacionId": 12,
  "fechaSolicitud": "2026-01-15",
  "valorReconocido": 500000,
  "observaciones": "Cobro vinculado a la radicación revisada"
}
```

Ejemplo de pago parcial:

```json
{
  "cobroId": 4,
  "entidadId": 1,
  "fechaPago": "2026-02-10",
  "valorPagado": 300000,
  "referencia": "TR-2026-001",
  "soporteDocumentoId": null
}
```

Si el valor supera el saldo, la respuesta es `400`. Si el soporte ya está registrado en otro pago, la respuesta es `409`. Cuando el saldo llega a cero, la incapacidad pasa a `PAGADA`.

### Conciliaciones, alertas, reportes, dashboard y auditoría

| Método | Ruta | Permiso requerido |
| --- | --- | --- |
| GET | `/api/conciliaciones` | `CONCILIACIONES_VER` |
| POST | `/api/conciliaciones` | `CONCILIACIONES_CONSOLIDAR` |
| GET | `/api/conciliaciones/:id/historial` | `CONCILIACIONES_VER` |
| POST | `/api/conciliaciones/:id/detalles` | `CONCILIACIONES_CONSOLIDAR` |
| DELETE | `/api/conciliaciones/:id/detalles/:pagoId` | `CONCILIACIONES_CONSOLIDAR` |
| PATCH | `/api/conciliaciones/:id/validar` | `CONCILIACIONES_VALIDAR` |
| GET | `/api/conciliaciones/:id` | `CONCILIACIONES_VER` |
| GET | `/api/alertas/resumen` | `ALERTAS_VER` |
| GET | `/api/alertas` | `ALERTAS_VER` |
| POST | `/api/alertas/generar` | `INCAPACIDADES_EDITAR` |
| PATCH | `/api/alertas/leidas` | `INCAPACIDADES_EDITAR` |
| PATCH | `/api/alertas/:id/leida` | `INCAPACIDADES_EDITAR` |
| GET | `/api/reportes/tipos` | `REPORTES_VER` |
| GET | `/api/reportes/:tipo?formato=csv\|json` | `REPORTES_VER` |
| GET | `/api/dashboard/resumen` | `INCAPACIDADES_VER` |
| GET | `/api/dashboard/graficas` | `INCAPACIDADES_VER` |
| GET | `/api/dashboard/ultimos-registros` | `INCAPACIDADES_VER` |
| GET | `/api/auditoria` | `AUDITORIA_VER` |

Tipos de reporte disponibles: `incapacidades`, `cobros-pendientes`, `pagos-realizados`, `pagos-pendientes`, `rechazadas`, `prolongadas` y `conciliaciones`. El formato `csv` agrega BOM UTF-8 para Excel y cabeceras `Content-Disposition: attachment`.

La generación de alertas es idempotente: repetir `POST /api/alertas/generar` no duplica avisos para la misma incapacidad y umbral.

## Frontend de la Etapa 5

Tecnologías: React 19, Vite 7, React Router 7, Axios, Bootstrap 5 y Recharts. No se usa TypeScript.

- `src/api/client.js`: base URL relativa `/api`, `withCredentials: true`, interceptor de errores y helper `mensajeError`.
- `src/context/AuthContext.jsx`: sesión en memoria, `/api/auth/me`, permisos y helper `tienePermiso`.
- `src/context/ToastContext.jsx`: notificaciones de éxito/error.
- `src/guards/RutaPrivada.jsx`: `RutaPrivada` (sesión) + `Permiso` (permiso). `AccesoDenegado` en `src/components/common/ManagePage.jsx`.
- `src/components/common/ManagePage.jsx`: base reutilizable de listados con búsqueda, filtros, paginación, modales y acciones por permiso.
- `src/components/layout/Layout.jsx` + `src/components/layout/navegacion.js` (`NAVEGACION`, `seccionesVisibles`): menú adaptable al rol; no se oculta más lógica.
- `src/pages`: dashboard con gráficas Recharts y pantallas de empleados, incapacidades, radicaciones, documentos, historial, cobros, pagos, conciliaciones, alertas, reportes, auditoría, usuarios, roles/permisos y 404.
- `src/utils`: formato de moneda/fechas, constantes y construcción de query params.

Rutas principales: `/login`, `/` (dashboard), `/empleados`, `/empleados/:id`, `/entidades`, `/incapacidades`, `/incapacidades/nueva`, `/incapacidades/:id`, `/incapacidades/:id/editar`, `/incapacidades/:id/radicaciones`, `/incapacidades/:id/documentos`, `/radicaciones`, `/documentos`, `/historial`, `/cobros`, `/pagos`, `/conciliaciones`, `/conciliaciones/:id`, `/alertas`, `/reportes`, `/auditoria`, `/usuarios`, `/roles`, `/entidades` y `*`.

`src/utils/listados.js` recorre las páginas de la API para que los selectores muestren todos los registros, sin enviar `limite` valores superiores al máximo de 100.

El frontend no guarda tokens en `localStorage`/`sessionStorage`; usa la cookie `httpOnly` de la API. El proxy de Vite solo existe para desarrollo; en producción el servidor web debe publicar `frontend/dist` y redirigir `/api` al backend.

## Pruebas y seguridad de la Etapa 6

Ejecutar desde `backend/`:

```powershell
npm test
```

La suite usa `node:test` y `fetch`. Las credenciales ya no están escritas en el código: se configuran por entorno y las pruebas que escriben solo se habilitan de forma explícita en una base aislada.

```powershell
$env:API_URL = 'http://localhost:4001'
$env:API_ADMIN_CORREO = 'verificador@incapacidades.local'
$env:API_ADMIN_PASSWORD = 'contraseña_del_administrador_de_pruebas'
$env:API_CONSULTA_CORREO = 'consulta@verificacion.local'      # opcional, para RBAC
$env:API_CONSULTA_PASSWORD = 'contraseña_de_lectura'
$env:PRUEBAS_ESCRITURA = '1'                                 # solo en BD aislada
npm test
```

Cubre health, login, RBAC, validación Zod, listados paginados, reportes CSV con BOM, rechazo de archivos con firma falsificada, regla cobro-radicación, límite de pago por saldo, CRUD manual de entidades y utilidades de dinero/CSV. Las pruebas dependientes de datos se omiten con un mensaje cuando la base está vacía.

Resultado verificado (ejecución real, no una recomendación): ver **"Revisión final — resultados de pruebas ejecutadas"** al final de este documento. No requiere http-server ni supertest.

Medidas de seguridad verificadas:

- Helmet, CORS restringido a `CORS_ORIGIN`, `x-powered-by` desactivado.
- Rate limit global de 1000 solicitudes por IP cada 15 minutos, más límite estricto de 10 intentos de login por 15 minutos.
- JWT en cookie `httpOnly`, `sameSite=lax`, `secure` en producción; bcryptjs con 12 rondas.
- RBAC con `requireAuth` y `requirePermission` en rutas sensibles; auditoría y reportes son permisos distintos.
- Zod valida params, query y body; errores 5xx no exponen stack al cliente.
- Documentos con MIME permitido, límite de tamaño, nombre UUID, validación de firma real PDF/JPG/PNG, prevención de path traversal y descarga autorizada.
- Prisma usa consultas parametrizadas; no hay SQL crudo construido con entrada del usuario.
- Sin secretos reales versionados: `.env` está ignorado, no hay contraseñas demo en el código ni en el frontend, y las cuentas de prueba quedaron desactivadas sin borrar su historial.

## Respuestas de la API

Todas las respuestas usan esta forma:

```json
{ "ok": true, "message": "Mensaje", "data": {} }
```

En caso de error:

```json
{ "ok": false, "message": "Mensaje de error", "details": {} }
```

## Notas técnicas

- Se fija Prisma `6.19.3` para mantener una configuración simple y compatible con JavaScript.
- Node y React se ejecutan en la máquina host; Docker se usa únicamente para PostgreSQL.
- Los documentos se guardan en `backend/storage/documentos`, fuera de `frontend/public`, y se descargan por un endpoint autorizado. Esa carpeta está ignorada por Git.
- Las migraciones se versionan en Git; los archivos `.env` no se versionan.
- `npm audit` en backend reporta 6 avisos (2 moderados y 4 altos) originados en dependencias de desarrollo: CLI de Prisma 6 y `nodemon`/`minimatch`. No están en las dependencias de ejecución de la API; Zod se actualizó a `4.6.7`. No se aplicó `npm audit fix --force` porque instalaría Prisma 7, cuyo generador principal produce archivos TypeScript y este proyecto debe permanecer en JavaScript. `npm install` en frontend terminó con 0 vulnerabilidades.
- La CLI de Prisma solo debe ejecutarse con el esquema local de confianza; no se procesan esquemas enviados por usuarios.
- Las contraseñas se cifran con `bcryptjs` (12 rondas) y nunca se devuelven en las respuestas.
- La cookie de sesión es `httpOnly` y `sameSite=lax`; en producción se envía con `secure`.
- Los datos de entrada se validan con Zod y las operaciones importantes se registran en `bitacora_auditoria` dentro de transacciones cuando afectan varias tablas.

---

# Revisión final integral (verificada ejecutando el sistema)

Resumen honesto de lo **ejecutado**, no solo recomendado. Stack sin cambios: React 19 + Vite 7 + Bootstrap 5; Node.js + Express 5 + JavaScript; Prisma 6.19.3; PostgreSQL 16 (Docker). No TypeScript, no PHP/Laravel, no MongoDB, no Ollama/IA. No se crearon roles/permisos. No se modificó ninguna migración. No se borró/eliminó nada. No `DROP`/`TRUNCATE`/`migrate reset`. No datos demo en la base habitual. No `git commit`/`git push`. No se sobrescribieron cambios pendientes. No se exponen secretos.

## Estado de hallazgos A1 / A2 / M1 / M2

| Hallazgo | Estado | Evidencia |
|---|---|---|
| **A1** Edición de incapacidades | ✅ Correcto, no modificado | `editarIncapacidad` + `validarEdicionPermitida`: solo `REGISTRADA`; con radicaciones no se cambia empleado/entidad; `FOR UPDATE`; revalida fechas/`fechaFin>=fechaInicio`; valida empleado/entidad; Zod estricto (sin `estado`,`codigo`,`registradaPorId`,`dias`); auditoría `INCAPACIDAD_EDITAR` con `cambios` antes/después; **historial intacto**; `INCAPACIDADES_EDITAR`; frontend `IncapacidadFormPage`. Pruebas `reglas-fase1.*`, `rbac*`, integración aislada. |
| **A2** Pagos y concurrencia | ✅ Correcto, no modificado | `crearPago`: `prisma.$transaction`; **`SELECT ... FOR UPDATE` incapacidad→cobro (orden consistente)**; saldo recalculado dentro del lock `Σ pagos`; `pagoDentroDeSaldo` inclusivo 2dp; 404 cobro inexistente; 400 cobro `COBRADO`/`RECHAZADO`, incapacidad `!=COBRADA`, entidad; no parciales; `COBRADO/GESTIONADO`; `PAGADA`; `saldoCobroDespues`; auditoría `PAGO_CREAR`; `PAGOS_CREAR`. Concurrencia controlada en BD aislada. |
| **M1** Paginación de pagos pendientes | ✅ Correcto, no modificado | `listarCobros` `soloPendientes` **SQL raw `COUNT`+`LIMIT/OFFSET`** sobre `cobros⨝incapacidades⨝empleados`, saldo `COALESCE(SUM(pagos))<valor_reconocido`, `ORDER BY`; `listarCobrosPendientes`; `listarPagosPendientes→listarCobrosPendientes`; `listarPagos` Prisma `count`+`skip/take`; filtros; `total/totalPaginas`; página vacía; `pagina/limite` + `max 100`; `listarTodo`; frontend Cobros/Pagos sin cambios. |
| **M2** Transiciones y rechazos | ✅ Correcto, no modificado | `validarCambioEstadoGenerico` bloquea `TRANSCRITA/COBRADA/RECHAZADA/PAGADA`; `TRANSICIONES_PERMITIDAS`; `PAGADA` terminal; rechazo formal `registrarRechazo` `FOR UPDATE` + `validarTransicion`; **`causal` obligatoria** + fecha + `registradoPorId` + radicación propia + historial + auditoría `RECHAZO_REGISTRAR`; rechazada→corregir→nueva radicación; **varias radicaciones conservadas, nada se borra, no se usa la última automáticamente**. |

## Roles y permisos (6 + 34, no reconstruido)

Sin cambios aquí. Verificado ejecutando: **ADMINISTRADOR 34**; GESTION_HUMANA 13; ADMINISTRACION_PERSONAL 14; TESORERIA 13; CONTABILIDAD 11; CONSULTA 8; total **34 permisos, 6 roles, sin duplicados**; cada ruta `requirePermission`; **403** sin permiso; sin sesión **401**; `requireAuth` relee permisos de PostgreSQL por petición; login/`/me` devuelven `permisos`; cambios de rol/permiso aplican tras re-login; no auto-elevación (no cambiar propio rol/permisos propios/auto-desactivar); menú + botones por permiso; `Consulta` solo lectura; admin administra/supervisa; `npm run seed` sincroniza matriz sin borrar usuarios. `npm test` + `frontend node --test` + `rbac-db` contra PostgreSQL. No se creó ningún rol/permiso ni se modificó la distribución.

## Prueba de funcionamiento integral (ejecutada en BASE AISLADA, no en la habitual)

Verificado por API contra una BD aislada `postgresql://...@localhost:5432/incapacidades_fase1_test` (creada; `prisma migrate deploy`; `seed`; **sin `DROP`, sin `migrate reset`, sin `TRUNCATE`, sin tocar la BD habitual, sin datos demo en ella**; datos ficticios solo en la BD aislada). Los 12 pasos funcionan de extremo a extremo (módulos comunicados):

1. Crear empleado (+editar) ✅
2. Registrar incapacidad (`REGISTRADA`) ✅
3. Adjuntar documento (PDF firma válida; descarga autorizada) ✅
4. Transcripción ✅ (flujo formal)
5. Crear radicación (`TRANSCRITA`) ✅
6. Registrar rechazo con causal (`RECHAZADA`; genérico `RECHAZADA`→400) ✅
7. Corregir + nueva radicación (`RECHAZADA→TRANSCRITA`; previa conservada; `numeroRadicado` propio) ✅
8. Crear cobro **seleccionando explícitamente `radicacionId`** (sin radicación→400; perteneciente; `COBRADA`) ✅
9. Pagos parciales sin superar saldo; excedente→400; saldo→`COBRADO`; `PAGADA` ✅
10. Conciliación (pagos en periodo; `CONCILIACIONES_CONSOLIDAR`+`CONCILIACIONES_VALIDAR`; **quien consolida no valida →403**; responsable/fecha/resultado/observaciones; historial) ✅
11. Historial de estados + **auditoría** + módulo Historial ✅
12. **Reportes** (7 tipos + CSV BOM) + **Dashboard** + **Alertas** + Conciliaciones + RBAC (`403`, Consulta solo lectura) ✅

## Revisión de interfaz (código + build; sin navegador manual)

Revisado `ManagePage`, `FormModal`, `FilterBar`, `DataTable`, `ConfirmModal`, `PageHeader`, `States`, páginas y `Layout`/`navegacion`. **Formularios controlados** (`value`+`onChange`; funcionales `setState`); **Botón Nuevo**; **Guardar**; **Limpiar** (formulario y filtros); **Cancelar**; `onSubmit`+`preventDefault`; `guardando`; **filtros** + `onBuscar`/`onLimpiar`; **selectores** (+ `camposSinOpciones`, `listarTodo` recorre páginas `limite<=100`); **paginación** (`Anterior/Siguiente`, `pagina/totalPaginas`, `total`, página vacía); **modales** (backdrop, `Esc`, `Cerrar`, `ConfirmModal`); **mensajes** (`toast`, `error`, `mensajeError`, `AccesoDenegado`, `EmptyState`, `Loading`, `ErrorState`); **carga** de tablas; **navegación**; **recarga** tras guardar/limpiar. Botones de crear/editar/anular/validar ocultos sin permiso. Diseño visual sin cambios. `npm run build` ✅. **No se ejecutó navegación manual en navegador** (no hay navegador; se verificó compilación + lógica + permisos + tests).

## Revisión final — resultados de pruebas EJECUTADAS

- **Backend `npm test`** (`node:test`, `node --test tests/*.test.js`): **85 tests, 52 pass, 0 fail, 33 skipped**. Saltadas = integración que exige backend vivo + credenciales + `PRUEBAS_ESCRITURA=1` + BD aislada; **no se cuentan como pasadas**.
- **Unitarias** `reglas-fase1`, `rbac*`, `autoproteccion`, `utils`, `api.integration` (no saltada parte). ✅
- **Integración BD aislada** `reglas-fase1.integration`: **7/7**; `fase1-verificacion.integration` (A1+A2+M1+M2 conjunto): **12/12**; **flujo integral API** (12 pasos + RBAC): OK (casos correctos + rechazados). 
- **Concurrencia controlada** `Promise.all` dos pagos `[201,400]`/`[201,201]`. ✅
- **`npx prisma validate`** ✅; **`prisma migrate deploy`** (BD aislada) ✅; **`npm run seed`** idempotente ✅; **`npm run build` frontend** ✅ (aviso de tamaño de chunk preexistente); **backend arranca** `Backend escuchando en http://localhost:4000` ✅; **`GET /api/health`** `baseDeDatos: conectada` ✅; **conexión PostgreSQL** ✅; **frontend `node --test`** menú 7/7 ✅.
- **No se afirma ninguna prueba no ejecutada.** Navegación manual en navegador y escritura contra la base **habitual** no ejecutadas (restricciones). BD aislada de prueba no se hace `DROP`.

## Instrucciones exactas para iniciar y probar manualmente (PowerShell, sin secretos)

```powershell
# 1) Bases y dependencias
cd sistema-incapacidades
Copy-Item database\.env.example database\.env          # edita POSTGRES_* con tus valores
Copy-Item backend\.env.example backend\.env            # edita DATABASE_URL, JWT_SECRET, CORS_ORIGIN...
docker compose --env-file database\.env -f database\compose.yaml up -d   # NO uses 'down -v', NO limpies volúmenes

# 2) Backend
cd backend
npm install
npx prisma validate
npx prisma migrate deploy                              # NO migrate reset
npx prisma generate
npm run seed                                           # solo catálogos: 6 roles + 34 permisos, no usuarios/demo
$env:ADMIN_NOMBRE = 'Administrador'
$env:ADMIN_CORREO = 'administrador@incapacidades.local'
# $env:ADMIN_PASSWORD = '...'  # si se omite, se genera una aleatoria que se muestra UNA vez
npm run crear:admin                                    # crea el primer administrador; no sobrescribe
npm run dev                                            # http://localhost:4000  (GET /api/health)

# 3) Frontend (otra terminal)
cd ..\frontend
npm install
npm run dev                                            # http://localhost:5173
npm run build                                          # producción -> frontend\dist
```

- Acceso: `http://localhost:5173`, login con el correo + contraseña generada por `npm run crear:admin`. Sesión = cookie `httpOnly` `incapacidades_token`. Menú según rol.
- Flujo manual sugerido = los 12 pasos de la sección "Prueba de funcionamiento integral". Crear datos propios (no hay datos demo); no crear usuarios de prueba en la base habitual.
- **Pruebas:** `cd backend; npm test`. Integración con escritura SOLO en BD aislada: `$env:API_URL=...; $env:API_ADMIN_CORREO=...; $env:API_ADMIN_PASSWORD=...; $env:PRUEBAS_ESCRITURA='1'; npm test`. Frontend: `node --test tests`. Nunca `migrate reset`/`DROP`/`TRUNCATE`, nunca contra la base habitual.
- **No se publican credenciales, contraseñas, tokens ni secretos**: `.env` ignorado; `.env.example` solo marcadores; `JWT_SECRET` aleatorio; contraseña de admin generada; no se devuelven `passwordHash`.
---

## Recuperación de contraseña SIN SMTP / sin correo (local)

**No SMTP, no Nodemailer, no servicios externos de correo.** ¿Olvidaste tu contraseña? en el login → `/recuperar`.

- `POST /api/auth/recuperar` `{correo}` → token criptográfico `crypto.randomBytes(32)`; **solo se guarda `sha256(token)`**; **20 min** (`PASSWORD_RESET_TOKEN_MINUTES`); **un solo uso**; **invalida solicitudes anteriores**; respuesta **genérica** (no revela si el correo existe); **no se imprime token**; **no token en respuesta normal**.
- `GET /api/auth/recuperar/validar?token=...` valida sin consumir; `POST /api/auth/recuperar/confirmar` `{token,password,passwordConfirmacion?}`; política de contraseña existente; **bcrypt**; **invalida sesiones anteriores** (`token_version++`).
- **Enlace local temporal (desarrollo):** en `NODE_ENV !== production`, la respuesta incluye `data.devResetUrl` (`/restablecer?token=...`) **para copiar manualmente**; la pantalla `/recuperar` muestra `Abrir enlace`/`Copiar`; **en producción `devResetUrl` siempre `null`**, no se expone; **no en logs**. Se puede desactivar en dev con `PASSWORD_RECOVERY_DEV_LINK=0`. No hay SMTP/proveedor.
- **Rate limit** `5/15 min`. Pruebas en BD aislada (`password-recovery.integration.test.js`).

### Restablecer contraseña de un usuario (admin) — sección 4
- **API:** `POST /api/usuarios/:id/reset-password` (`USUARIOS_EDITAR`, solo admin). Body `{password?}`. Si `password`, valida política; si se omite, **genera temporal segura** devuelta **una sola vez** (`temporalPassword`, no se guarda/loguea). **bcrypt + `token_version++`** (revoca sesiones del afectado). No toca correo/rol/permisos; no crea/borra. En frontend: **Usuarios → Restablecer contraseña**. Política opcional "establecer propia al ingresar" con `temporalPassword`.
- **Activar cuenta:** `PATCH /api/usuarios/:id {activo:true}` (admin). Reactiva sin borrar; combinar con reset. **No se crea administrador.** No se comparte contraseña entre usuarios. Cuentas `@incapacidades.test` inactivas se conservan (no se borran; no hay relaciones operativas; tienen auditoría conservada).
- **Script:** `npm run reset:password` (`ADMIN_CORREO`, `ADMIN_NEW_PASSWORD`, sin imprimir secreto, `bcrypt`, `token_version++`, no rol/permisos/correo, no crea/borra).

### Consolidar administradores (único admin activo)
`npm run consolidar:admin` (`ADMIN_NEW_PASSWORD`): conserva `administrador@incapacidades.local`, contraseña nueva bcrypt; **verifica acceso principal ANTES de desactivar secundaria**; desactiva `admin.fase1@incapacidades.local` (no borra, no cambia su clave); **no crea admin; no roles/permisos; revoca sesiones**; no imprime secreto.

## `token_version` (revocación de sesiones)
Migración aditiva `20261203000000_password_recovery`. `usuarios.token_version` default 0; JWT firma `tv`; `requireAuth` rechaza token con versión previa → `401`. Incrementa al cambiar contraseña, recuperar, reset admin, desactivar, `PATCH /usuarios/:id` con `password`. Tabla `recuperaciones_password`. No `DROP`/`TRUNCATE`/`migrate reset`; no se modifica migración previa.

## Env (recuperación)
`PASSWORD_RESET_TOKEN_MINUTES=20`, `FRONTEND_URL=http://localhost:5173`, `PASSWORD_RECOVERY_DEV_LINK=`, `NODE_ENV`. **Sin `SMTP_*`, sin `Nodemailer`.**