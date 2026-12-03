import test from 'node:test';
import assert from 'node:assert/strict';
import { seccionesVisibles } from '../src/components/layout/navegacion.js';
import { PERMISOS_POR_ROL } from '../../backend/src/config/permissions.js';

function itemsVisibles(rol) {
  const permisos = PERMISOS_POR_ROL[rol] ?? [];
  return seccionesVisibles((permiso) => permisos.includes(permiso))
    .flatMap((seccion) => seccion.items.map((item) => item.a));
}

test('ADMINISTRADOR ve todos los modulos del menu', () => {
  const rutas = itemsVisibles('ADMINISTRADOR');
  for (const ruta of ['/', '/empleados', '/entidades', '/incapacidades', '/radicaciones', '/documentos', '/historial', '/cobros', '/pagos', '/conciliaciones', '/alertas', '/reportes', '/auditoria', '/usuarios', '/roles']) {
    assert.ok(rutas.includes(ruta), `Administrador debe ver ${ruta}`);
  }
});

test('CONSULTA ve solo modulos de lectura autorizada, nada financiera ni administrativa', () => {
  const rutas = itemsVisibles('CONSULTA');
  for (const ruta of ['/empleados', '/incapacidades', '/radicaciones', '/documentos', '/historial', '/reportes']) {
    assert.ok(rutas.includes(ruta), `Consulta debe ver ${ruta}`);
  }
  for (const ruta of ['/cobros', '/pagos', '/conciliaciones', '/alertas', '/usuarios', '/roles', '/auditoria']) {
    assert.ok(!rutas.includes(ruta), `Consulta no debe ver ${ruta}`);
  }
});

test('GESTION_HUMANA no ve modulos financieros ni administracion de usuarios', () => {
  const rutas = itemsVisibles('GESTION_HUMANA');
  assert.ok(rutas.includes('/incapacidades'));
  assert.ok(rutas.includes('/radicaciones'));
  assert.ok(rutas.includes('/documentos'));
  assert.ok(rutas.includes('/alertas'));
  assert.ok(rutas.includes('/reportes'));
  assert.ok(!rutas.includes('/cobros'));
  assert.ok(!rutas.includes('/pagos'));
  assert.ok(!rutas.includes('/conciliaciones'));
  assert.ok(!rutas.includes('/usuarios'));
  assert.ok(!rutas.includes('/roles'));
  assert.ok(!rutas.includes('/auditoria'));
});

test('ADMINISTRACION_PERSONAL ve empleados/entidades/incapacidades pero no financiero ni admin', () => {
  const rutas = itemsVisibles('ADMINISTRACION_PERSONAL');
  assert.ok(rutas.includes('/empleados'));
  assert.ok(rutas.includes('/entidades'));
  assert.ok(rutas.includes('/incapacidades'));
  assert.ok(!rutas.includes('/cobros'));
  assert.ok(!rutas.includes('/pagos'));
  assert.ok(!rutas.includes('/conciliaciones'));
  assert.ok(!rutas.includes('/usuarios'));
  assert.ok(!rutas.includes('/roles'));
});

test('TESORERIA ve cobros/pagos y alertas, no conciliaciones ni administracion', () => {
  const rutas = itemsVisibles('TESORERIA');
  assert.ok(rutas.includes('/cobros'));
  assert.ok(rutas.includes('/pagos'));
  assert.ok(rutas.includes('/alertas'));
  assert.ok(rutas.includes('/reportes'));
  assert.ok(!rutas.includes('/conciliaciones'), 'Tesoreria no ve conciliaciones');
  assert.ok(!rutas.includes('/usuarios'));
  assert.ok(!rutas.includes('/roles'));
});

test('CONTABILIDAD ve movimientos y conciliaciones, no administracion', () => {
  const rutas = itemsVisibles('CONTABILIDAD');
  assert.ok(rutas.includes('/cobros'));
  assert.ok(rutas.includes('/pagos'));
  assert.ok(rutas.includes('/conciliaciones'));
  assert.ok(rutas.includes('/reportes'));
  assert.ok(!rutas.includes('/usuarios'));
  assert.ok(!rutas.includes('/roles'));
  // empleados es acceso de lectura (EMPLEADOS_VER), no administracion de empleados
  assert.ok(rutas.includes('/empleados'));
});

test('secciones sin items autorizados se ocultan (no pantallas vacias)', () => {
  const secciones = seccionesVisibles(() => false);
  assert.deepEqual(secciones, []);
});
