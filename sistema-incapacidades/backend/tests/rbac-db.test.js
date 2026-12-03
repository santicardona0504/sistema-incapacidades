import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/utils/prisma.js';
import { PERMISOS_POR_ROL } from '../src/config/permissions.js';

let baseDisponible = false;

before(async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    baseDisponible = true;
  } catch {
    baseDisponible = false;
  }
});

after(async () => {
  await prisma.$disconnect();
});

test('la base de datos refleja la matriz RBAC de los seis roles', async (contexto) => {
  if (!baseDisponible) {
    contexto.skip('Base de datos no disponible para verificar la matriz RBAC');
    return;
  }

  const roles = await prisma.rol.findMany({
    where: { nombre: { in: Object.keys(PERMISOS_POR_ROL) } },
    include: { permisos: { include: { permiso: { select: { clave: true } } } } }
  });

  assert.equal(roles.length, 6, 'deben existir los seis roles del sistema');

  for (const [nombre, esperados] of Object.entries(PERMISOS_POR_ROL)) {
    const rol = roles.find((item) => item.nombre === nombre);
    assert.ok(rol, `debe existir el rol ${nombre}`);

    const claves = rol.permisos.map((item) => item.permiso.clave).sort();
    assert.deepEqual(claves, [...esperados].sort(), `la base no coincide con la matriz de ${nombre}`);
  }
});
