import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/utils/password.js';
import { passwordSchema } from '../src/modules/usuarios/usuario.validation.js';

/**
 * Restablece la contraseña de UNA cuenta existente con la que tu eliges.
 *
 *   $env:ADMIN_CORREO = 'admin.fase1@incapacidades.local'
 *   $env:ADMIN_NEW_PASSWORD = '...'   # tu clave; no se muestra ni se guarda en claro
 *   npm run reset:password
 *
 * - Valida politica (min 8, mayuscula, minuscula, numero, especial).
 * - bcrypt (hashPassword, 12). No imprime la contraseña. No la guarda en archivos.
 * - Incrementa token_version => revoca sesiones anteriores (JWT previos invalidos).
 * - No cambia correo, rol, permisos, ni otros campos. No crea ni elimina usuarios. No toca otras cuentas.
 */

const prisma = new PrismaClient();

async function main() {
  const correo = (process.env.ADMIN_CORREO ?? '').trim().toLowerCase();
  const nueva = process.env.ADMIN_NEW_PASSWORD;

  if (!correo) throw new Error('Falta ADMIN_CORREO.');
  if (!nueva) throw new Error('Falta ADMIN_NEW_PASSWORD (variable de entorno segura; no se muestra en consola).');

  const politica = passwordSchema.safeParse(nueva);
  if (!politica.success) {
    throw new Error('La contraseña no cumple la política: mínimo 8, mayúscula, minúscula, número y carácter especial.');
  }

  const usuario = await prisma.usuario.findUnique({ where: { correo } });
  if (!usuario) throw new Error(`No existe la cuenta ${correo}. No se crea nada.`);
  if (!usuario.activo) throw new Error(`La cuenta ${correo} no está activa.`);

  const passwordHash = await hashPassword(politica.data);

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({ where: { id: usuario.id }, data: { passwordHash, tokenVersion: { increment: 1 } } });
    await tx.bitacoraAuditoria.create({
      data: { usuarioId: usuario.id, accion: 'PASSWORD_ADMIN_RESET', entidad: 'USUARIO', entidadId: usuario.id, detalles: { via: 'script reset-password', sesionesRevocadas: true } }
    });
  });

  console.log(`Contraseña actualizada para ${correo}.`);
  console.log('  bcrypt aplicado; sesiones anteriores revocadas; rol/permisos/correo intactos; nada eliminado.');
  console.log('  No se muestra la contraseña. Inicia sesión con tu contraseña nueva.');
}

main()
  .catch((error) => { console.error(error.message ?? error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
