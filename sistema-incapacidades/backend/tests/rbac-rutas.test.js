import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { app } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';
import { env } from '../src/config/env.js';
import { PERMISOS_POR_ROL } from '../src/config/permissions.js';

/**
 * Verifica el cableado real de las rutas HTTP: cada rol de la matriz recibe
 * 403 cuando intenta una operación de otra área. Se sustituye únicamente la
 * carga del usuario autenticado para no crear usuarios ni datos de prueba.
 */

const ROLES = Object.keys(PERMISOS_POR_ROL);
const usuarios = Object.fromEntries(
  ROLES.map((rol, indice) => [
    rol,
    {
      id: 9000 + indice,
      nombre: `Prueba ${rol}`,
      correo: `${rol.toLowerCase()}@prueba.local`,
      activo: true,
      ultimoAcceso: null,
      creadoEn: new Date(),
      rol: {
        id: 8000 + indice,
        nombre: rol,
        descripcion: '',
        permisos: PERMISOS_POR_ROL[rol].map((clave) => ({ permiso: { clave } }))
      }
    }
  ])
);

let servidor;
let baseUrl;
let findUniqueOriginal;

before(async () => {
  findUniqueOriginal = prisma.usuario.findUnique;
  prisma.usuario.findUnique = async ({ where }) => {
    const id = Number(where.id);
    return Object.values(usuarios).find((usuario) => usuario.id === id) ?? null;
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
  const token = jwt.sign({ sub: usuarios[rol].id }, env.JWT_SECRET, { expiresIn: '5m' });
  return `${env.JWT_COOKIE_NAME}=${token}`;
}

async function peticion(rol, ruta, { metodo = 'GET', cuerpo } = {}) {
  const cabeceras = {};
  if (rol) cabeceras.Cookie = cookieDe(rol);
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';

  return fetch(`${baseUrl}${ruta}`, {
    method: metodo,
    headers: cabeceras,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined
  });
}

const CASOS_DENEGADOS = {
  CONSULTA: [
    ['POST', '/api/empleados'],
    ['POST', '/api/incapacidades'],
    ['POST', '/api/cobros'],
    ['POST', '/api/pagos'],
    ['GET', '/api/cobros'],
    ['GET', '/api/pagos'],
    ['GET', '/api/conciliaciones'],
    ['GET', '/api/alertas'],
    ['GET', '/api/auditoria'],
    ['GET', '/api/reportes/cobros-pendientes'],
    ['PATCH', '/api/conciliaciones/1/validar'],
    ['POST', '/api/alertas/generar'],
    ['PATCH', '/api/alertas/1/leida'],
    ['PATCH', '/api/roles/1/permisos'],
    ['POST', '/api/usuarios']
  ],
  GESTION_HUMANA: [
    ['POST', '/api/cobros'],
    ['POST', '/api/pagos'],
    ['POST', '/api/conciliaciones'],
    ['GET', '/api/cobros'],
    ['GET', '/api/pagos'],
    ['GET', '/api/conciliaciones'],
    ['GET', '/api/reportes/cobros-pendientes'],
    ['PATCH', '/api/conciliaciones/1/validar'],
    ['POST', '/api/usuarios'],
    ['PATCH', '/api/roles/1/permisos']
  ],
  ADMINISTRACION_PERSONAL: [
    ['POST', '/api/incapacidades'],
    ['PATCH', '/api/incapacidades/1'],
    ['POST', '/api/radicaciones/incapacidad/1'],
    ['POST', '/api/cobros'],
    ['POST', '/api/pagos'],
    ['GET', '/api/cobros'],
    ['GET', '/api/pagos'],
    ['GET', '/api/conciliaciones'],
    ['GET', '/api/alertas'],
    ['GET', '/api/reportes/conciliaciones'],
    ['POST', '/api/alertas/generar']
  ],
  TESORERIA: [
    ['PATCH', '/api/incapacidades/1'],
    ['POST', '/api/radicaciones/incapacidad/1'],
    ['POST', '/api/conciliaciones'],
    ['GET', '/api/conciliaciones'],
    ['GET', '/api/reportes/conciliaciones'],
    ['PATCH', '/api/conciliaciones/1/validar'],
    ['POST', '/api/alertas/generar'],
    ['PATCH', '/api/alertas/1/leida'],
    ['POST', '/api/usuarios'],
    ['PATCH', '/api/roles/1/permisos']
  ],
  CONTABILIDAD: [
    ['POST', '/api/pagos'],
    ['POST', '/api/cobros'],
    ['PATCH', '/api/incapacidades/1'],
    ['POST', '/api/empleados'],
    ['POST', '/api/radicaciones/incapacidad/1'],
    ['POST', '/api/alertas/generar'],
    ['POST', '/api/usuarios']
  ]
};

for (const [rol, casos] of Object.entries(CASOS_DENEGADOS)) {
  test(`${rol} recibe 403 en las operaciones de otras áreas`, async () => {
    for (const [metodo, ruta] of casos) {
      const respuesta = await peticion(rol, ruta, {
        metodo,
        cuerpo: metodo === 'GET' ? undefined : {}
      });
      assert.equal(
        respuesta.status,
        403,
        `${rol} no debería poder ${metodo} ${ruta} (recibió ${respuesta.status})`
      );
    }
  });
}

test('sin sesión las rutas protegidas responden 401', async () => {
  const respuesta = await peticion(null, '/api/empleados', { metodo: 'POST', cuerpo: {} });
  assert.equal(respuesta.status, 401);
});

test('ADMINISTRADOR no recibe 403 al superar el control de permisos', async () => {
  const respuesta = await peticion('ADMINISTRADOR', '/api/empleados', { metodo: 'POST', cuerpo: {} });
  assert.notEqual(respuesta.status, 403);
});

test('el dashboard de Gestión Humana no expone métricas financieras', async () => {
  const respuesta = await peticion('GESTION_HUMANA', '/api/dashboard/resumen');
  assert.equal(respuesta.status, 200);

  const { data } = await respuesta.json();
  assert.equal(data.cobrosPendientes, undefined);
  assert.equal(data.pagosRealizados, undefined);
  assert.equal(data.totalPagosRealizados, undefined);
  assert.equal(data.conciliaciones, undefined);
  assert.notEqual(data.alertasNoLeidas, undefined);
});

test('Tesorería recibe cobros y pagos, pero no métricas de conciliación', async () => {
  const respuesta = await peticion('TESORERIA', '/api/dashboard/resumen');
  assert.equal(respuesta.status, 200);

  const { data } = await respuesta.json();
  assert.notEqual(data.cobrosPendientes, undefined);
  assert.notEqual(data.pagosRealizados, undefined);
  assert.equal(data.conciliaciones, undefined);
  assert.equal(data.conciliacionesValidadas, undefined);
});

test('cada rol solo recibe los tipos de reporte de su área', async () => {
  const esperados = {
    GESTION_HUMANA: ['incapacidades', 'prolongadas', 'rechazadas'],
    ADMINISTRACION_PERSONAL: ['incapacidades', 'rechazadas'],
    TESORERIA: ['cobros-pendientes', 'incapacidades', 'pagos-pendientes', 'pagos-realizados', 'prolongadas', 'rechazadas'],
    CONTABILIDAD: ['cobros-pendientes', 'conciliaciones', 'incapacidades', 'pagos-pendientes', 'pagos-realizados', 'rechazadas'],
    CONSULTA: ['incapacidades', 'rechazadas']
  };

  for (const [rol, tiposEsperados] of Object.entries(esperados)) {
    const respuesta = await peticion(rol, '/api/reportes/tipos');
    assert.equal(respuesta.status, 200, `${rol} debería poder consultar sus tipos de reporte`);

    const { data } = await respuesta.json();
    assert.deepEqual([...data].sort(), [...tiposEsperados].sort(), `tipos de reporte incorrectos para ${rol}`);
  }
});
