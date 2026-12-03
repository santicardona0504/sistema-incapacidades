import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, comparePassword } from '../src/utils/password.js';
import { crearUsuarioSchema } from '../src/modules/usuarios/usuario.validation.js';

/**
 * Consolida administradores: deja UNA sola cuenta de administrador activa.
 *
 * - Conserva `administrador@incapacidades.local` como administrador principal.
 * - Establece una contraseña nueva segura mediante bcrypt (hashPassword).
 * - Desactiva (no elimina) `admin.fase1@incapacidades.local`.
 * - Revoca sesiones anteriores de ambas cuentas incrementando `tokenVersion`
 *   (los JWT previos quedan invalidos). No cambia la contraseña de la cuenta
 *   secundaria. No crea administradores. No modifica roles ni permisos. No
 *   borra registros. No toca ninguna otra cuenta.
 * - No imprime ni guarda la contraseña ni ningun token.
 *
 * Requiere variable de entorno ADMIN_NEW_PASSWORD (no se pide en consola para
 * no exponerla en el historial; no se escribe en logs ni archivos).
 *
 *   $env:ADMIN_NEW_PASSWORD = '...'   # tu clave segura, no se muestra
 *   npm run consolidar:admin
 */

const PRINCIPAL = 'administrador@incapacidades.local';
const SECUNDARIA = 'admin.fase1@incapacidades.local';

const prisma = new PrismaClient();

async function main() {
  const nuevaPassword = process.env.ADMIN_NEW_PASSWORD;

  if (!nuevaPassword) {
    throw new Error('Falta ADMIN_NEW_PASSWORD. Defínela en una variable de entorno segura; no se pide ni se muestra en consola.');
  }

  // Validar política de seguridad existente (min 8, mayúscula, minúscula, dígito, especial)
  // sin imprimir el valor.
  try {
    const rolProbe = 1;
    crearUsuarioSchema.parse({ body: { nombre: 'probe', correo: PRINCIPAL, password: nuevaPassword, rolId: rolProbe, activo: true } });
  } catch {
    throw new Error('ADMIN_NEW_PASSWORD no cumple la política de seguridad: mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial.');
  }

  await prisma.$transaction(async (tx) => {
    // ---------- Verificación de condiciones ANTES de modificar nada ----------
    const [principal, secundaria] = await Promise.all([
      tx.usuario.findUnique({ where: { correo: PRINCIPAL }, include: { rol: { include: { permisos: true } } } }),
      tx.usuario.findUnique({ where: { correo: SECUNDARIA }, include: { rol: { include: { permisos: true } } } })
    ]);

    if (!principal) throw new Error(`No existe la cuenta ${PRINCIPAL}`);
    if (!secundaria) throw new Error(`No existe la cuenta ${SECUNDARIA}`);
    if (!principal.activo) throw new Error(`${PRINCIPAL} no está activa`);
    if (!secundaria.activo) throw new Error(`${SECUNDARIA} no está activa`);
    if (principal.rol?.nombre !== 'ADMINISTRADOR') throw new Error(`${PRINCIPAL} no tiene rol Administrador`);
    if (secundaria.rol?.nombre !== 'ADMINISTRADOR') throw new Error(`${SECUNDARIA} no tiene rol Administrador`);
    if ((principal.rol?.permisos?.length ?? 0) < 34) throw new Error(`${PRINCIPAL} no tiene los 34 permisos administrativos`);

    // No crear otro administrador; no modificar roles/permisos.
    // ---------- Cambios ----------

    // 1) Principal: contraseña nueva (bcrypt) + revocar sesiones anteriores.
    const passwordHash = await hashPassword(nuevaPassword);
    await tx.usuario.update({
      where: { id: principal.id },
      data: { passwordHash, tokenVersion: { increment: 1 } }
    });

    // VERIFICAR que la cuenta principal pueda usarse con la nueva contraseña ANTES de desactivar la secundaria.
    const principalActualizado = await tx.usuario.findUnique({ where: { id: principal.id }, select: { passwordHash: true, activo: true, rol: { select: { nombre: true } } } });
    const accesoPrincipal = await comparePassword(nuevaPassword, principalActualizado.passwordHash);
    if (!accesoPrincipal || !principalActualizado.activo || principalActualizado.rol?.nombre !== 'ADMINISTRADOR') {
      throw new Error('No se pudo verificar el acceso de la cuenta principal; se revierte todo y NO se desactiva la secundaria.');
    }

    // 2) Secundaria: desactivar (no borrar; no cambiar su contraseña; no tocar rol/permisos) + revocar sesiones.
    await tx.usuario.update({
      where: { id: secundaria.id },
      data: { activo: false, tokenVersion: { increment: 1 } }
    });

    // 3) Auditoría sin secretos.
    await tx.bitacoraAuditoria.create({
      data: {
        usuarioId: principal.id,
        accion: 'PASSWORD_ADMIN_RESET',
        entidad: 'USUARIO',
        entidadId: principal.id,
        detalles: { via: 'script consolidar-admin', sesionesRevocadas: true, motivo: 'Cambio de contraseña administrador principal' }
      }
    });
    await tx.bitacoraAuditoria.create({
      data: {
        usuarioId: principal.id,
        accion: 'SESIONES_REVOCADAS',
        entidad: 'USUARIO',
        entidadId: principal.id,
        detalles: { via: 'script consolidar-admin' }
      }
    });
    await tx.bitacoraAuditoria.create({
      data: {
        usuarioId: principal.id,
        accion: 'USUARIO_DESACTIVAR',
        entidad: 'USUARIO',
        entidadId: secundaria.id,
        detalles: { correo: SECUNDARIA, motivo: 'Consolidación de administradores; conservar único admin activo', sesionesRevocadas: true, registrosConservados: true }
      }
    });
    await tx.bitacoraAuditoria.create({
      data: {
        usuarioId: principal.id,
        accion: 'SESIONES_REVOCADAS',
        entidad: 'USUARIO',
        entidadId: secundaria.id,
        detalles: { via: 'script consolidar-admin', motivo: 'usuario desactivado' }
      }
    });
  });

  // Verificación final sin exponer secretos.
  const adminsActivos = await prisma.usuario.count({ where: { activo: true, rol: { nombre: 'ADMINISTRADOR' } } });
  const principal = await prisma.usuario.findUnique({ where: { correo: PRINCIPAL }, select: { activo: true, tokenVersion: true, rol: { select: { nombre: true } }, rolId: true } });
  const secundaria = await prisma.usuario.findUnique({ where: { correo: SECUNDARIA }, select: { activo: true, tokenVersion: true, rol: { select: { nombre: true } } } });
  const permisosPrincipal = await prisma.rolPermiso.count({ where: { rolId: principal.rolId } });

  console.log('Consolidación de administradores completada.');
  console.log(`  Administradores activos totales: ${adminsActivos}`);
  console.log(`  Principal ${PRINCIPAL}: activo=${principal.activo}, rol=${principal.rol.nombre}, permisos=${permisosPrincipal}, sesiones anteriores revocadas=true`);
  console.log(`  Secundaria ${SECUNDARIA}: activo=${secundaria.activo}, rol=${secundaria.rol.nombre}, sesiones anteriores revocadas=true, registros conservados=true, contraseña NO modificada`);
  console.log('  No se muestra ninguna contraseña ni token. No se creó otro administrador. No se modificaron roles ni permisos. No se borró ningún registro.');
}

main()
  .catch((error) => {
    console.error(error.message ?? error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
