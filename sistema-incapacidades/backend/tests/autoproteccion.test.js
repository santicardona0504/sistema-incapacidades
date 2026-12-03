import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/utils/prisma.js';
import { editarUsuario, desactivarUsuario } from '../src/modules/usuarios/usuario.service.js';
import { asignarPermisos } from '../src/modules/roles/roles.service.js';

/**
 * Comprueba las defensas que evitan que un usuario eleve sus propios permisos.
 * Los casos se detienen antes de escribir en la base, por lo que no crean ni
 * modifican registros.
 */

async function conReemplazo(objeto, clave, reemplazo, ejecutar) {
  const original = objeto[clave];
  objeto[clave] = reemplazo;

  try {
    return await ejecutar();
  } finally {
    objeto[clave] = original;
  }
}

async function rechazaCon403(promesa) {
  await assert.rejects(promesa, (error) => {
    assert.equal(error?.statusCode, 403);
    return true;
  });
}

test('un usuario no puede cambiar su propio rol', async () => {
  await conReemplazo(
    prisma.usuario,
    'findUnique',
    async () => ({ id: 7, rolId: 2, activo: true }),
    async () => rechazaCon403(
      editarUsuario(7, { rolId: 3 }, { usuario: { id: 7, rol: { id: 2 } } })
    )
  );
});

test('un usuario no puede desactivarse a sí mismo desde la edición ni desde la baja', async () => {
  await conReemplazo(
    prisma.usuario,
    'findUnique',
    async () => ({ id: 7, rolId: 2, activo: true }),
    async () => {
      await rechazaCon403(
        editarUsuario(7, { activo: false }, { usuario: { id: 7, rol: { id: 2 } } })
      );
      await rechazaCon403(
        desactivarUsuario(7, { usuario: { id: 7, rol: { id: 2 } } })
      );
    }
  );
});

test('un usuario no puede modificar los permisos de su propio rol', async () => {
  await conReemplazo(
    prisma.rol,
    'findUnique',
    async () => ({ id: 2, nombre: 'ADMINISTRADOR' }),
    async () => rechazaCon403(
      asignarPermisos(2, [1], { usuario: { id: 7, rol: { id: 2 } } })
    )
  );
});
