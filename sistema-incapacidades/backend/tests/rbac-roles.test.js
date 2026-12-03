import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { app } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';
import { env } from '../src/config/env.js';
import { PERMISOS, PERMISOS_POR_ROL } from '../src/config/permissions.js';
import { autenticar } from '../src/modules/auth/auth.service.js';
import { hashPassword } from '../src/utils/password.js';
import { validarConciliacion } from '../src/modules/conciliaciones/conciliacion.service.js';

/**
 * Pruebas obligatorias de la reorganizacion RBAC (requisito 7).
 *
 * No crean, modifican ni eliminan registros reales: sustituyen la carga del
 * usuario autenticado y verifican la autorizacion. Las lecturas publicas
 * contra PostgreSQL son de solo lectura. Las operaciones restringidas se
 * comprueban por su respuesta HTTP 403, que el middleware emite antes de
 * tocar la base de datos.
 */

const CLAVES = PERMISOS.map((p) => p.clave);
const ROLES = Object.keys(PERMISOS_POR_ROL);
const SEIS_ROLES = ['ADMINISTRADOR', 'GESTION_HUMANA', 'ADMINISTRACION_PERSONAL', 'TESORERIA', 'CONTABILIDAD', 'CONSULTA'];
const PERMISOS_ESCRITURA = /_(CREAR|EDITAR|DESACTIVAR|SUBIR|ASIGNAR|CONSOLIDAR|VALIDAR)$/;

let servidor;
let baseUrl;
let findUniqueOriginal;

const usuarios = Object.fromEntries(
  ROLES.map((rol, i) => [rol, {
    id: 7000 + i,
    nombre: `RBAC ${rol}`,
    correo: `${rol.toLowerCase()}@rbac.local`,
    activo: true,
    ultimoAcceso: null,
    creadoEn: new Date(),
    rolId: 6000 + i,
    rol: { id: 6000 + i, nombre: rol, descripcion: '', permisos: PERMISOS_POR_ROL[rol].map((clave) => ({ permiso: { clave } })) }
  }])
);

before(async () => {
  findUniqueOriginal = prisma.usuario.findUnique;
  prisma.usuario.findUnique = async ({ where }) => {
    const id = Number(where?.id);
    return Object.values(usuarios).find((u) => u.id === id) ?? null;
  };
  servidor = app.listen(0);
  await new Promise((resolve) => servidor.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  prisma.usuario.findUnique = findUniqueOriginal;
  if (servidor) await new Promise((resolve) => servidor.close(resolve));
  await prisma.$disconnect();
});

function cookieDe(rol) {
  return `${env.JWT_COOKIE_NAME}=${jwt.sign({ sub: usuarios[rol].id }, env.JWT_SECRET, { expiresIn: '5m' })}`;
}

async function peticion(rol, ruta, { metodo = 'GET', cuerpo } = {}) {
  const cabeceras = { Cookie: cookieDe(rol) };
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
  });
  return respuesta;
}

// ---------- 0. Estructura ----------
test('RBAC: exactamente seis roles y 34 permisos sin duplicados', () => {
  assert.deepEqual([...SEIS_ROLES].sort(), [...ROLES].sort());
  assert.equal(ROLES.length, 6);
  assert.equal(CLAVES.length, 34);
  assert.equal(new Set(CLAVES).size, 34);
});

// ---------- 1. Administrador: acceso completo ----------
test('1. ADMINISTRADOR conserva los 34 permisos y no recibe 403 en ningun modulo', async () => {
  assert.deepEqual([...PERMISOS_POR_ROL.ADMINISTRADOR].sort(), [...CLAVES].sort());
  const rutas = [
    '/api/empleados', '/api/entidades', '/api/incapacidades', '/api/radicaciones', '/api/documentos',
    '/api/historial', '/api/cobros', '/api/pagos', '/api/conciliaciones', '/api/alertas',
    '/api/reportes/tipos', '/api/auditoria', '/api/usuarios', '/api/roles', '/api/permisos', '/api/dashboard/resumen'
  ];
  for (const ruta of rutas) {
    const respuesta = await peticion('ADMINISTRADOR', ruta);
    assert.notEqual(respuesta.status, 403, `ADMINISTRADOR no debe recibir 403 en ${ruta} (recibio ${respuesta.status})`);
  }
});

// ---------- 2/3. Gestion Humana ----------
test('2. GESTION_HUMANA puede registrar y tramitar incapacidades (sin tocar pagos)', async () => {
  const permisos = PERMISOS_POR_ROL.GESTION_HUMANA;
  for (const clave of ['INCAPACIDADES_VER', 'INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'RADICACIONES_CREAR', 'DOCUMENTOS_SUBIR']) {
    assert.ok(permisos.includes(clave), `GH debe tener ${clave}`);
  }
  // registrar incapacidad: pasa el permiso (400 por cuerpo invalido, nunca 403)
  const post = await peticion('GESTION_HUMANA', '/api/incapacidades', { metodo: 'POST', cuerpo: {} });
  assert.notEqual(post.status, 403);
  // tramitar: radicacion + rechazo + documentos
  const radicacion = await peticion('GESTION_HUMANA', '/api/radicaciones/incapacidad/1', { metodo: 'POST', cuerpo: {} });
  assert.notEqual(radicacion.status, 403);
  const rechazo = await peticion('GESTION_HUMANA', '/api/incapacidades/1/rechazos', { metodo: 'POST', cuerpo: {} });
  assert.notEqual(rechazo.status, 403);
});

test('3. GESTION_HUMANA no puede registrar pagos ni cobros ni conciliaciones', async () => {
  assert.ok(!PERMISOS_POR_ROL.GESTION_HUMANA.some((c) => /^(COBROS|PAGOS|CONCILIACIONES)_/.test(c)));
  assert.equal((await peticion('GESTION_HUMANA', '/api/pagos', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('GESTION_HUMANA', '/api/cobros', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('GESTION_HUMANA', '/api/conciliaciones', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('GESTION_HUMANA', '/api/conciliaciones/1/validar', { metodo: 'PATCH', cuerpo: {} })).status, 403);
});

// ---------- 4/5. Administracion de Personal ----------
test('4. ADMINISTRACION_PERSONAL puede crear y actualizar empleados', async () => {
  const permisos = PERMISOS_POR_ROL.ADMINISTRACION_PERSONAL;
  for (const clave of ['EMPLEADOS_VER', 'EMPLEADOS_CREAR', 'EMPLEADOS_EDITAR', 'EMPLEADOS_DESACTIVAR']) {
    assert.ok(permisos.includes(clave), `Admin Personal debe tener ${clave}`);
  }
  assert.notEqual((await peticion('ADMINISTRACION_PERSONAL', '/api/empleados', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.notEqual((await peticion('ADMINISTRACION_PERSONAL', '/api/empleados/1', { metodo: 'PATCH', cuerpo: { nombres: 'X' } })).status, 403);
});

test('5. ADMINISTRACION_PERSONAL no puede modificar radicaciones ni rechazos ni incapacidades', async () => {
  const permisos = PERMISOS_POR_ROL.ADMINISTRACION_PERSONAL;
  assert.ok(!permisos.includes('RADICACIONES_CREAR'));
  assert.ok(!permisos.includes('INCAPACIDADES_CREAR'));
  assert.ok(!permisos.includes('INCAPACIDADES_EDITAR'));
  assert.equal((await peticion('ADMINISTRACION_PERSONAL', '/api/radicaciones/incapacidad/1', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('ADMINISTRACION_PERSONAL', '/api/incapacidades/1/rechazos', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('ADMINISTRACION_PERSONAL', '/api/incapacidades/1', { metodo: 'PATCH', cuerpo: {} })).status, 403);
});

// ---------- 6/7. Tesoreria ----------
test('6. TESORERIA puede crear cobros y registrar pagos (con radicacion obligatoria)', async () => {
  const permisos = PERMISOS_POR_ROL.TESORERIA;
  for (const clave of ['COBROS_VER', 'COBROS_CREAR', 'PAGOS_VER', 'PAGOS_CREAR', 'RADICACIONES_VER', 'INCAPACIDADES_VER']) {
    assert.ok(permisos.includes(clave), `Tesoreria debe tener ${clave}`);
  }
  assert.notEqual((await peticion('TESORERIA', '/api/cobros', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.notEqual((await peticion('TESORERIA', '/api/pagos', { metodo: 'POST', cuerpo: {} })).status, 403);
  // radicacion es obligatoria en el cobro: sin ella -> 400, nunca se crea
  const sinRadicacion = await peticion('TESORERIA', '/api/cobros', {
    metodo: 'POST', cuerpo: { incapacidadId: 1, numeroSolicitud: 'X', fechaSolicitud: '2026-01-01', valorReconocido: 1000 }
  });
  assert.equal(sinRadicacion.status, 400);
});

test('7. TESORERIA no puede realizar conciliaciones ni modificar incapacidades/empleados/radicaciones', async () => {
  const permisos = PERMISOS_POR_ROL.TESORERIA;
  assert.ok(!permisos.some((c) => c.startsWith('CONCILIACIONES_')));
  assert.ok(!permisos.includes('INCAPACIDADES_EDITAR') && !permisos.includes('INCAPACIDADES_CREAR'));
  assert.ok(!permisos.includes('EMPLEADOS_EDITAR') && !permisos.includes('EMPLEADOS_CREAR'));
  assert.ok(!permisos.includes('RADICACIONES_CREAR'));
  assert.equal((await peticion('TESORERIA', '/api/conciliaciones', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('TESORERIA', '/api/conciliaciones/1/validar', { metodo: 'PATCH', cuerpo: {} })).status, 403);
  assert.equal((await peticion('TESORERIA', '/api/conciliaciones/1/detalles', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('TESORERIA', '/api/incapacidades/1', { metodo: 'PATCH', cuerpo: {} })).status, 403);
  assert.equal((await peticion('TESORERIA', '/api/empleados/1', { metodo: 'PATCH', cuerpo: {} })).status, 403);
  assert.equal((await peticion('TESORERIA', '/api/radicaciones/incapacidad/1', { metodo: 'POST', cuerpo: {} })).status, 403);
});

// ---------- 8/9. Contabilidad ----------
test('8. CONTABILIDAD puede consultar movimientos, saldos, historial y realizar conciliaciones', async () => {
  const permisos = PERMISOS_POR_ROL.CONTABILIDAD;
  for (const clave of ['COBROS_VER', 'PAGOS_VER', 'CONCILIACIONES_VER', 'CONCILIACIONES_CONSOLIDAR', 'CONCILIACIONES_VALIDAR', 'REPORTES_VER', 'HISTORIAL_VER']) {
    assert.ok(permisos.includes(clave), `Contabilidad debe tener ${clave}`);
  }
  for (const ruta of ['/api/cobros', '/api/pagos', '/api/cobros/pendientes', '/api/pagos/pendientes', '/api/conciliaciones', '/api/reportes/tipos']) {
    assert.notEqual((await peticion('CONTABILIDAD', ruta)).status, 403, ruta);
  }
  assert.notEqual((await peticion('CONTABILIDAD', '/api/conciliaciones', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.notEqual((await peticion('CONTABILIDAD', '/api/conciliaciones/1/validar', { metodo: 'PATCH', cuerpo: {} })).status, 403);
});

test('9. CONTABILIDAD no puede registrar pagos, crear cobros, modificar incapacidades/empleados ni administrar roles', async () => {
  const permisos = PERMISOS_POR_ROL.CONTABILIDAD;
  for (const clave of ['PAGOS_CREAR', 'COBROS_CREAR', 'INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'EMPLEADOS_CREAR', 'EMPLEADOS_EDITAR', 'RADICACIONES_CREAR', 'USUARIOS_EDITAR', 'PERMISOS_ASIGNAR', 'ROLES_VER']) {
    assert.ok(!permisos.includes(clave), `Contabilidad no debe tener ${clave}`);
  }
  assert.equal((await peticion('CONTABILIDAD', '/api/pagos', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('CONTABILIDAD', '/api/cobros', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('CONTABILIDAD', '/api/incapacidades/1', { metodo: 'PATCH', cuerpo: {} })).status, 403);
  assert.equal((await peticion('CONTABILIDAD', '/api/empleados', { metodo: 'POST', cuerpo: {} })).status, 403);
  assert.equal((await peticion('CONTABILIDAD', '/api/roles/1/permisos', { metodo: 'PATCH', cuerpo: { permisoIds: [] } })).status, 403);
});

test('8b. separacion: quien consolida una conciliacion no puede validarla', async () => {
  const original = prisma.conciliacion.findUnique;
  const originalTx = prisma.$transaction;
  const base = {
    id: 1, periodo: '2026-01', estado: 'EN_REVISION', consolidadaPorId: 50, validadaPorId: null,
    fechaValidacion: null, observaciones: null, fechaInicio: new Date('2026-01-01'), fechaFin: new Date('2026-01-31'),
    creadoEn: new Date(), actualizadoEn: new Date(), detalles: [{ diferencia: '0' }],
    consolidadaPor: { id: 50, nombre: 'Consolida' }, validadaPor: null
  };
  prisma.conciliacion.findUnique = async () => ({ ...base });
  prisma.$transaction = async (fn) => fn({
    conciliacion: { update: async () => ({ ...base, estado: 'VALIDADA', validadaPorId: 99, validadaPor: { id: 99, nombre: 'Valida' } }) },
    bitacoraAuditoria: { create: async () => ({}) }
  });
  try {
    // mismo usuario que consolido -> 403
    await assert.rejects(
      validarConciliacion(1, {}, { usuario: { id: 50 }, ip: '127.0.0.1' }),
      (error) => error.statusCode === 403
    );
    // otro usuario -> valida
    const resultado = await validarConciliacion(1, {}, { usuario: { id: 99 }, ip: '127.0.0.1' });
    assert.equal(resultado.estado, 'VALIDADA');
  } finally {
    prisma.conciliacion.findUnique = original;
    prisma.$transaction = originalTx;
  }
});

// ---------- 10/11. Consulta ----------
test('10. CONSULTA puede visualizar informacion autorizada', async () => {
  const permisos = PERMISOS_POR_ROL.CONSULTA;
  for (const clave of ['EMPLEADOS_VER', 'INCAPACIDADES_VER', 'RADICACIONES_VER', 'DOCUMENTOS_VER', 'HISTORIAL_VER', 'REPORTES_VER']) {
    assert.ok(permisos.includes(clave), `Consulta debe tener ${clave}`);
  }
  for (const ruta of ['/api/empleados', '/api/incapacidades', '/api/radicaciones', '/api/documentos', '/api/historial', '/api/reportes/tipos']) {
    assert.notEqual((await peticion('CONSULTA', ruta)).status, 403, ruta);
  }
});

test('11. CONSULTA no puede crear, editar, eliminar, aprobar, registrar pagos ni modificar', async () => {
  const permisos = PERMISOS_POR_ROL.CONSULTA;
  // ningun permiso de escritura
  assert.deepEqual(permisos.filter((c) => PERMISOS_ESCRITURA.test(c)), []);
  const intentos = [
    ['POST', '/api/empleados', {}], ['PATCH', '/api/empleados/1', { nombres: 'X' }], ['PATCH', '/api/empleados/1/estado', { activo: false }],
    ['POST', '/api/incapacidades', {}], ['PATCH', '/api/incapacidades/1', {}], ['PATCH', '/api/incapacidades/1/estado', { estado: 'PAGADA' }],
    ['POST', '/api/incapacidades/1/rechazos', {}], ['POST', '/api/radicaciones/incapacidad/1', {}],
    ['POST', '/api/cobros', {}], ['POST', '/api/pagos', {}], ['POST', '/api/conciliaciones', {}], ['PATCH', '/api/conciliaciones/1/validar', {}],
    ['POST', '/api/alertas/generar', {}], ['PATCH', '/api/alertas/1/leida', {}],
    ['PATCH', '/api/roles/1/permisos', { permisoIds: [] }], ['POST', '/api/usuarios', {}],
    ['POST', '/api/entidades', {}], ['PATCH', '/api/entidades/1', {}]
  ];
  for (const [metodo, ruta, cuerpo] of intentos) {
    const respuesta = await peticion('CONSULTA', ruta, { metodo, cuerpo });
    assert.equal(respuesta.status, 403, `CONSULTA no debe poder ${metodo} ${ruta} (recibio ${respuesta.status})`);
  }
});

// ---------- 12. Operacion directa por API sin permiso ----------
test('12. un usuario sin permiso no puede ejecutar la operacion directamente por la API', async () => {
  // CONSULTA intenta escrituras financieras y administrativas directamente
  assert.equal((await peticion('CONSULTA', '/api/pagos', { metodo: 'POST', cuerpo: { cobroId: 1, entidadId: 1, fechaPago: '2026-01-01', valorPagado: 100 } })).status, 403);
  assert.equal((await peticion('CONSULTA', '/api/roles/1/permisos', { metodo: 'PATCH', cuerpo: { permisoIds: [1, 2, 3] } })).status, 403);
  assert.equal((await peticion('CONSULTA', '/api/usuarios', { metodo: 'POST', cuerpo: { nombre: 'X', correo: 'x@x.co', password: 'Clave.Segura123', rolId: 1 } })).status, 403);
  // sin sesion -> 401
  const sinSesion = await fetch(`${baseUrl}/api/pagos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(sinSesion.status, 401);
});

// ---------- 14. Cambios de permisos aplican tras re-login ----------
test('14. los permisos se cargan en el inicio de sesion y los cambios aplican tras re-login', async () => {
  const originalFindUnique = prisma.usuario.findUnique;
  const originalTx = prisma.$transaction;
  const hash = await hashPassword('Clave.Segura123');
  let permisosActuales = ['INCAPACIDADES_VER'];
  prisma.usuario.findUnique = async () => ({
    id: 4242, nombre: 'Cambiante', correo: 'cambiante@x.local', activo: true, ultimoAcceso: null, creadoEn: new Date(),
    passwordHash: hash, rolId: 2,
    rol: { id: 2, nombre: 'GESTION_HUMANA', descripcion: '', permisos: permisosActuales.map((clave) => ({ permiso: { clave } })) }
  });
  prisma.$transaction = async (fn) => fn({ usuario: { update: async () => ({}) }, bitacoraAuditoria: { create: async () => ({}) } });
  try {
    const antes = await autenticar({ correo: 'cambiante@x.local', password: 'Clave.Segura123' }, {});
    assert.deepEqual(antes.permisos, ['INCAPACIDADES_VER']);
    assert.ok(!antes.permisos.includes('INCAPACIDADES_CREAR'));

    // un administrador asigna un permiso adicional al rol
    permisosActuales = ['INCAPACIDADES_VER', 'INCAPACIDADES_CREAR'];

    // re-login: se vuelven a leer los permisos desde la base de datos
    const despues = await autenticar({ correo: 'cambiante@x.local', password: 'Clave.Segura123' }, {});
    assert.ok(despues.permisos.includes('INCAPACIDADES_CREAR'));

    // y la autorizacion por peticion tambien refleja el cambio inmediatamente
    const sesion = `${env.JWT_COOKIE_NAME}=${jwt.sign({ sub: 4242 }, env.JWT_SECRET, { expiresIn: '5m' })}`;
    prisma.usuario.findUnique = async () => ({
      id: 4242, nombre: 'Cambiante', correo: 'cambiante@x.local', activo: true, ultimoAcceso: null, creadoEn: new Date(),
      rol: { id: 2, nombre: 'GESTION_HUMANA', descripcion: '', permisos: permisosActuales.map((clave) => ({ permiso: { clave } })) }
    });
    const respuesta = await fetch(`${baseUrl}/api/incapacidades`, { method: 'POST', headers: { Cookie: sesion, 'Content-Type': 'application/json' }, body: '{}' });
    assert.notEqual(respuesta.status, 403, 'con el permiso recien asignado la peticion debe pasar el control de autorizacion');
  } finally {
    prisma.usuario.findUnique = originalFindUnique;
    prisma.$transaction = originalTx;
  }
});

// ---------- No elevacion de privilegios ----------
test('un usuario no puede elevar sus propios permisos ni cambiar su rol', async () => {
  // ADMINISTRADOR (tiene USUARIOS_EDITAR) intenta cambiar su propio rol
  const admin = usuarios.ADMINISTRADOR;
  const sesion = `${env.JWT_COOKIE_NAME}=${jwt.sign({ sub: admin.id }, env.JWT_SECRET, { expiresIn: '5m' })}`;
  const respuesta = await fetch(`${baseUrl}/api/usuarios/${admin.id}`, {
    method: 'PATCH', headers: { Cookie: sesion, 'Content-Type': 'application/json' }, body: JSON.stringify({ rolId: admin.rolId + 1 })
  });
  assert.equal(respuesta.status, 403, 'no puede cambiar su propio rol');
  // (la proteccion sobre permisos de su propio rol se cubre en autoproteccion.test.js)
});
