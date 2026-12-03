import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../utils/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/api-response.js';
import { hashPassword } from '../../utils/password.js';
import { passwordSchema } from '../usuarios/usuario.validation.js';
import { registrarAuditoria } from '../auditoria/audit.service.js';
import { enviarCorreoRecuperacion } from '../../utils/mailer.js';

const TOKEN_BYTES = 32;

/** SHA-256 hex del token original. En la base solo se guarda este hash. */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function generarToken() {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

function minutosExpiracion() {
  return env.PASSWORD_RESET_TOKEN_MINUTES ?? 20;
}

/**
 * Solicita recuperacion. NO revela si el correo esta registrado: respuesta
 * siempre generica. Invalida solicitudes anteriores del usuario. No imprime ni
 * devuelve el token; solo lo envia por correo. No modifica el usuario.
 */
export async function solicitarRecuperacion(correo, req, { enviarCorreo = enviarCorreoRecuperacion } = {}) {
  const correoNormalizado = String(correo ?? '').trim().toLowerCase();
  const mensajeGenerico = 'Si el correo corresponde a una cuenta activa, recibirás instrucciones para restablecer tu contraseña.';

  if (!correoNormalizado) {
    return { ok: true, message: mensajeGenerico };
  }

  // SMTP primero: si no se puede enviar, error controlado IDENTICO para cualquier correo
  // (no revela si el correo esta registrado ni token).
  const puedeEnviar = typeof enviarCorreo === 'function' && (enviarCorreo !== enviarCorreoRecuperacion || Boolean(env.SMTP_HOST));
  if (!puedeEnviar) {
    throw new AppError(503, 'El servicio de correo no está configurado; no es posible enviar la recuperación.');
  }

  const usuario = await prisma.usuario.findUnique({ where: { correo: correoNormalizado }, select: { id: true, nombre: true, correo: true, activo: true } });

  // Auditoria sin revelar si existe; sin token; sin contrasena.
  try {
    await registrarAuditoria({
      usuarioId: usuario?.id ?? null,
      accion: 'PASSWORD_RECUPERACION_SOLICITADA',
      entidad: 'USUARIO',
      entidadId: usuario?.id ?? null,
      detalles: { canal: 'email' },
      req
    });
  } catch { /* la auditoria no debe romper la respuesta generica */ }

  // Cuenta inexistente o inactiva: misma respuesta generica, sin crear token ni revelar.
  if (!usuario || !usuario.activo) {
    return { ok: true, message: mensajeGenerico };
  }

  const token = generarToken();
  const tokenHash = hashToken(token);
  const expiraEn = new Date(Date.now() + minutosExpiracion() * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    // Invalidar solicitudes anteriores (no usadas) del usuario.
    await tx.recuperacionPassword.updateMany({
      where: { usuarioId: usuario.id, usadoEn: null, invalidadoEn: null },
      data: { invalidadoEn: new Date() }
    });
    await tx.recuperacionPassword.create({
      data: { usuarioId: usuario.id, tokenHash, expiraEn }
    });
  });

  const resetUrl = `${(env.FRONTEND_URL ?? 'http://localhost:5173').replace(/\/$/, '')}/restablecer?token=${encodeURIComponent(token)}`;

  try {
    await enviarCorreo({ to: usuario.correo, nombre: usuario.nombre, resetUrl, expiraMinutos: minutosExpiracion() });
  } catch (error) {
    // Si no se puede enviar, invalidar el token recien creado y responder error controlado sin revelarlo.
    try {
      await prisma.recuperacionPassword.updateMany({ where: { tokenHash }, data: { invalidadoEn: new Date() } });
    } catch { /* noop */ }
    if (error instanceof AppError) throw error;
    throw new AppError(503, 'No fue posible enviar el correo de recuperación. Verifica la configuración SMTP.');
  }

  return { ok: true, message: mensajeGenerico };
}

async function buscarTokenValido(token) {
  const tokenHash = hashToken(String(token ?? ''));
  const registro = await prisma.recuperacionPassword.findUnique({ where: { tokenHash }, include: { usuario: { select: { id: true, activo: true } } } });
  if (!registro) throw new AppError(400, 'Token de recuperación inválido');
  if (registro.usadoEn) throw new AppError(400, 'Token de recuperación ya utilizado');
  if (registro.invalidadoEn) throw new AppError(400, 'Token de recuperación invalidado');
  if (registro.expiraEn.getTime() < Date.now()) throw new AppError(400, 'Token de recuperación expirado');
  if (!registro.usuario?.activo) throw new AppError(400, 'Token de recuperación inválido');
  return registro;
}

/** Valida el token SIN consumirlo. No revela datos del usuario. */
export async function validarTokenRecuperacion(token) {
  await buscarTokenValido(token);
  return { ok: true, message: 'Token válido', expiraEn: null };
}

/** Confirma cambio de contrasena. Token de un solo uso; invalida anteriores; revoca sesiones. */
export async function confirmarRecuperacion(token, nuevaPassword, req) {
  // Politica de seguridad existente (min 8, mayuscula, minuscula, digito, especial). No imprime valor.
  const parsed = passwordSchema.safeParse(nuevaPassword);
  if (!parsed.success) {
    throw new AppError(400, 'La contraseña no cumple la política de seguridad: mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial');
  }

  const pre = await buscarTokenValido(token);
  const tokenHash = pre.tokenHash;
  const usuarioId = pre.usuarioId;

  const passwordHash = await hashPassword(parsed.data);

  await prisma.$transaction(async (tx) => {
    // Re-validar dentro de la transaccion (uso unico / invalidacion atomica).
    const registro = await tx.recuperacionPassword.findUnique({ where: { tokenHash } });
    if (!registro || registro.usadoEn || registro.invalidadoEn || registro.expiraEn.getTime() < Date.now()) {
      throw new AppError(400, 'Token de recuperación inválido, expirado o ya utilizado');
    }

    // Marcar token usado + invalidar solicitudes anteriores de este usuario.
    await tx.recuperacionPassword.update({ where: { tokenHash }, data: { usadoEn: new Date() } });
    await tx.recuperacionPassword.updateMany({
      where: { usuarioId, tokenHash: { not: tokenHash }, usadoEn: null, invalidadoEn: null },
      data: { invalidadoEn: new Date() }
    });

    // SOLO cambia la contrasena + revoca sesiones. No toca correo, rol, permisos ni otros campos. No crea cuentas.
    await tx.usuario.update({
      where: { id: usuarioId },
      data: { passwordHash, tokenVersion: { increment: 1 } }
    });

    await registrarAuditoria({ usuarioId, accion: 'PASSWORD_RECUPERACION_COMPLETADA', entidad: 'USUARIO', entidadId: usuarioId, detalles: { canal: 'email' }, req, client: tx });
    await registrarAuditoria({ usuarioId, accion: 'SESIONES_REVOCADAS', entidad: 'USUARIO', entidadId: usuarioId, detalles: { motivo: 'cambio de contraseña' }, req, client: tx });
  });

  return { ok: true, message: 'Contraseña actualizada. Inicia sesión con tu contraseña nueva.' };
}
