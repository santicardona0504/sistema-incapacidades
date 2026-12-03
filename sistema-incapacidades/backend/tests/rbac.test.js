import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISOS,
  PERMISOS_POR_ROL,
  PERMISOS_POR_REPORTE,
  puedeVerReporte
} from '../src/config/permissions.js';
import { requirePermission, requireRole } from '../src/middlewares/auth.middleware.js';

const CLAVES = PERMISOS.map((permiso) => permiso.clave);

const MATRIZ_ESPERADA = {
  ADMINISTRADOR: CLAVES,
  GESTION_HUMANA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'INCAPACIDADES_CREAR',
    'INCAPACIDADES_EDITAR',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_SUBIR',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'RADICACIONES_CREAR',
    'HISTORIAL_VER',
    'ALERTAS_VER',
    'REPORTES_VER'
  ],
  ADMINISTRACION_PERSONAL: [
    'ENTIDADES_VER',
    'ENTIDADES_CREAR',
    'ENTIDADES_EDITAR',
    'ENTIDADES_DESACTIVAR',
    'EMPLEADOS_VER',
    'EMPLEADOS_CREAR',
    'EMPLEADOS_EDITAR',
    'EMPLEADOS_DESACTIVAR',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'REPORTES_VER'
  ],
  TESORERIA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'COBROS_VER',
    'COBROS_CREAR',
    'PAGOS_VER',
    'PAGOS_CREAR',
    'ALERTAS_VER',
    'REPORTES_VER'
  ],
  CONTABILIDAD: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'COBROS_VER',
    'PAGOS_VER',
    'CONCILIACIONES_VER',
    'CONCILIACIONES_CONSOLIDAR',
    'CONCILIACIONES_VALIDAR',
    'REPORTES_VER'
  ],
  CONSULTA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'REPORTES_VER'
  ]
};

function ejecutarMiddleware(middleware, req) {
  return new Promise((resolve) => {
    middleware(req, {}, (error) => resolve(error));
  });
}

test('se mantienen exactamente 6 roles y 34 permisos sin duplicados', () => {
  assert.equal(CLAVES.length, 34);
  assert.equal(new Set(CLAVES).size, 34);
  assert.deepEqual(Object.keys(PERMISOS_POR_ROL).sort(), Object.keys(MATRIZ_ESPERADA).sort());
  assert.equal(Object.keys(PERMISOS_POR_ROL).length, 6);
});

test('la matriz configurada coincide con la matriz RBAC aprobada', () => {
  for (const [rol, clavesEsperadas] of Object.entries(MATRIZ_ESPERADA)) {
    const claves = PERMISOS_POR_ROL[rol];
    assert.equal(new Set(claves).size, claves.length, `${rol} no debe tener permisos duplicados`);
    assert.deepEqual(
      [...claves].sort(),
      [...clavesEsperadas].sort(),
      `Los permisos de ${rol} no coinciden con la matriz aprobada`
    );
    for (const clave of claves) {
      assert.ok(CLAVES.includes(clave), `${rol} tiene un permiso inexistente: ${clave}`);
    }
  }
});

test('ADMINISTRADOR conserva los 34 permisos de supervisión', () => {
  assert.deepEqual([...PERMISOS_POR_ROL.ADMINISTRADOR].sort(), [...CLAVES].sort());
  assert.equal(PERMISOS_POR_ROL.ADMINISTRADOR.length, 34);
});

test('GESTION_HUMANA tramita incapacidades sin permisos financieros ni administrativos', () => {
  const claves = PERMISOS_POR_ROL.GESTION_HUMANA;
  for (const clave of ['INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'RADICACIONES_CREAR', 'DOCUMENTOS_SUBIR', 'ALERTAS_VER']) {
    assert.ok(claves.includes(clave), `Gestión Humana debe conservar ${clave}`);
  }
  for (const clave of ['COBROS_VER', 'COBROS_CREAR', 'PAGOS_VER', 'PAGOS_CREAR', 'CONCILIACIONES_VER', 'CONCILIACIONES_CONSOLIDAR', 'CONCILIACIONES_VALIDAR', 'USUARIOS_VER', 'ROLES_VER', 'PERMISOS_ASIGNAR']) {
    assert.ok(!claves.includes(clave), `Gestión Humana no debe tener ${clave}`);
  }
});

test('ADMINISTRACION_PERSONAL administra empleados sin editar incapacidades ni radicaciones', () => {
  const claves = PERMISOS_POR_ROL.ADMINISTRACION_PERSONAL;
  for (const clave of ['EMPLEADOS_CREAR', 'EMPLEADOS_EDITAR', 'EMPLEADOS_DESACTIVAR', 'ENTIDADES_CREAR', 'ENTIDADES_EDITAR', 'ENTIDADES_DESACTIVAR']) {
    assert.ok(claves.includes(clave), `Administración de Personal debe tener ${clave}`);
  }
  for (const clave of ['INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'RADICACIONES_CREAR', 'COBROS_VER', 'PAGOS_VER', 'CONCILIACIONES_VER', 'USUARIOS_EDITAR', 'PERMISOS_ASIGNAR']) {
    assert.ok(!claves.includes(clave), `Administración de Personal no debe tener ${clave}`);
  }
});

test('TESORERIA registra cobros y pagos sin conciliar ni modificar incapacidades', () => {
  const claves = PERMISOS_POR_ROL.TESORERIA;
  for (const clave of ['COBROS_VER', 'COBROS_CREAR', 'PAGOS_VER', 'PAGOS_CREAR', 'INCAPACIDADES_VER', 'RADICACIONES_VER']) {
    assert.ok(claves.includes(clave), `Tesorería debe tener ${clave}`);
  }
  for (const clave of ['INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'RADICACIONES_CREAR', 'CONCILIACIONES_VER', 'CONCILIACIONES_CONSOLIDAR', 'CONCILIACIONES_VALIDAR', 'USUARIOS_EDITAR', 'PERMISOS_ASIGNAR']) {
    assert.ok(!claves.includes(clave), `Tesorería no debe tener ${clave}`);
  }
});

test('CONTABILIDAD concilia y valida sin registrar pagos ni editar incapacidades', () => {
  const claves = PERMISOS_POR_ROL.CONTABILIDAD;
  for (const clave of ['COBROS_VER', 'PAGOS_VER', 'CONCILIACIONES_VER', 'CONCILIACIONES_CONSOLIDAR', 'CONCILIACIONES_VALIDAR']) {
    assert.ok(claves.includes(clave), `Contabilidad debe tener ${clave}`);
  }
  for (const clave of ['PAGOS_CREAR', 'COBROS_CREAR', 'INCAPACIDADES_CREAR', 'INCAPACIDADES_EDITAR', 'EMPLEADOS_CREAR', 'EMPLEADOS_EDITAR', 'RADICACIONES_CREAR', 'USUARIOS_EDITAR', 'PERMISOS_ASIGNAR']) {
    assert.ok(!claves.includes(clave), `Contabilidad no debe tener ${clave}`);
  }
});

test('CONSULTA solo conserva permisos de lectura', () => {
  const claves = PERMISOS_POR_ROL.CONSULTA;
  const escritura = claves.filter((clave) => /_(CREAR|EDITAR|DESACTIVAR|SUBIR|ASIGNAR|CONSOLIDAR|VALIDAR)$/.test(clave));
  assert.deepEqual(escritura, [], 'Consulta no debe tener permisos de escritura');
  for (const clave of ['EMPLEADOS_VER', 'INCAPACIDADES_VER', 'RADICACIONES_VER', 'DOCUMENTOS_VER', 'REPORTES_VER']) {
    assert.ok(claves.includes(clave), `Consulta debe conservar ${clave}`);
  }
  for (const clave of ['COBROS_VER', 'PAGOS_VER', 'CONCILIACIONES_VER', 'ALERTAS_VER']) {
    assert.ok(!claves.includes(clave), `Consulta no debe ver ${clave}`);
  }
});

test('los reportes se restringen por área según los permisos del rol', () => {
  assert.equal(puedeVerReporte('incapacidades', PERMISOS_POR_ROL.CONSULTA), true);
  assert.equal(puedeVerReporte('cobros-pendientes', PERMISOS_POR_ROL.CONSULTA), false);
  assert.equal(puedeVerReporte('conciliaciones', PERMISOS_POR_ROL.CONSULTA), false);

  assert.equal(puedeVerReporte('cobros-pendientes', PERMISOS_POR_ROL.TESORERIA), true);
  assert.equal(puedeVerReporte('conciliaciones', PERMISOS_POR_ROL.TESORERIA), false);

  assert.equal(puedeVerReporte('conciliaciones', PERMISOS_POR_ROL.CONTABILIDAD), true);
  assert.equal(puedeVerReporte('pagos-realizados', PERMISOS_POR_ROL.CONTABILIDAD), true);

  assert.equal(puedeVerReporte('prolongadas', PERMISOS_POR_ROL.GESTION_HUMANA), true);
  assert.equal(puedeVerReporte('prolongadas', PERMISOS_POR_ROL.ADMINISTRACION_PERSONAL), false);

  assert.equal(Object.keys(PERMISOS_POR_REPORTE).length, 7);
});

test('requirePermission autoriza si el usuario tiene al menos uno de los permisos y devuelve 403 si no', async () => {
  const autorizado = await ejecutarMiddleware(
    requirePermission('COBROS_VER', 'PAGOS_VER'),
    { usuario: { id: 1 }, permisos: ['PAGOS_VER'] }
  );
  assert.equal(autorizado, undefined);

  const denegado = await ejecutarMiddleware(
    requirePermission('COBROS_CREAR'),
    { usuario: { id: 1 }, permisos: ['COBROS_VER'] }
  );
  assert.equal(denegado?.statusCode, 403);
});

test('requirePermission devuelve 401 cuando no hay usuario autenticado', async () => {
  const error = await ejecutarMiddleware(requirePermission('INCAPACIDADES_VER'), { permisos: [] });
  assert.equal(error?.statusCode, 401);
});

test('requireRole bloquea roles no autorizados con 403', async () => {
  const permitido = await ejecutarMiddleware(
    requireRole('ADMINISTRADOR'),
    { usuario: { rol: { nombre: 'ADMINISTRADOR' } } }
  );
  assert.equal(permitido, undefined);

  const denegado = await ejecutarMiddleware(
    requireRole('ADMINISTRADOR'),
    { usuario: { rol: { nombre: 'CONSULTA' } } }
  );
  assert.equal(denegado?.statusCode, 403);
});
