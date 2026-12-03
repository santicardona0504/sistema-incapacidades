import { createHash, randomBytes } from 'node:crypto';
import { prisma } from '../../utils/prisma.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/api-response.js';
import { hashPassword } from '../../utils/password.js';
import { passwordSchema } from '../usuarios/usuario.validation.js';
import { registrarAuditoria } from '../auditoria/audit.service.js';

const TOKEN_BYTES = 32;
const MENSAJE_GENERICO = 'Si el correo corresponde a una cuenta activa, podrás restablecer tu contraseña con el enlace temporal.';
const MINUTOS_EXPIRACION = 20;

/** SHA-256 hex del token original. En la base solo se guarda este hash. */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function generarToken() {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

function minutosExpiracion() {
  return env.PASSWORD_RESET_TOKEN_MINUTES ?? MINUTOS_EXPIRACION;
}

/** Enlace de restablecimiento (relativo a la app frontend). */
export function construirResetUrl(token) {
  const base = (env.FRONTEND_URL ?? 'http://localhost:5173').replace(/\/$/, '');
  return `${base}/restablecer?token=${encodeURIComponent(token)}`;
}

/**
 * Enlace local temporal visible SOLO en desarrollo. En produccion NUNCA se
 * expone. No se imprime en logs. No es una respuesta "normal": requiere entorno
 * no productivo. El mensaje es generico y no revela si el correo existe.
 */
function esEntornoDesarrollo() {
  return (process.env.NODE_ENV ?? env.NODE_ENV) !== 'production' && process.env.PASSWORD_RECOVERY_DEV_LINK !== '0';
}

/**
 * Solicita recuperacion SIN correo electronico (no SMTP, no Nodemailer, no
 * servicios externos). Genera token criptograficamente seguro; guarda solo el
 * hash; 20 min; un solo uso; invalida solicitudes anteriores. NO revela si el
 * correo esta registrado. NO imprime token. NO devuelve token en respuesta
 * normal; en desarrollo local incluye `devResetUrl` para copiarlo manualmente.
 */
export async function solicitarRecuperacion(correo, req) {
  const correoNormalizado = String(correo ?? '').trim().toLowerCase();

  // Auditoria sin revelar si existe; sin token; sin contrasena.
  let usuario = null;
  if (correoNormalizado) {
    usuario = await prisma.usuario.findUnique({ where: { correo: correoNormalizado }, select: { id: true, nombre: true, correo: true, activo: true } });
  }

  try {
    await registrarAuditoria({
      usuarioId: usuario?.id ?? null,
      accion: 'PASSWORD_RECUPERACION_SOLICITADA',
      entidad: 'USUARIO',
      entidadId: usuario?.id ?? null,
      detalles: { canal: 'local' },
      req
    });
  } catch { /* la auditoria no rompe la respuesta generica */ }

  // Respuesta generica SIEMPRE. Cuenta inexistente/inactiva: sin token, sin revelar.
  if (!usuario || !usuario.activo) {
    return { ok: true, message: MENSAJE_GENERICO };
  }

  const token = generarToken();
  const tokenHash = hashToken(token);
  const expiraEn = new Date(Date.now() + minutosExpiracion() * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.recuperacionPassword.updateMany({
      where: { usuarioId: usuario.id, usadoEn: null, invalidadoEn: null },
      data: { invalidadoEn: new Date() }
    });
    await tx.recuperacionPassword.create({ data: { usuarioId: usuario.id, tokenHash, expiraEn } });
  });

  const resetUrl = construirResetUrl(token);
  const respuesta = { ok: true, message: MENSAJE_GENERICO };

  // Enlace local temporal para copiar manualmente: SOLO en desarrollo, nunca en produccion, no en logs.
  if (esEntornoDesarrollo()) {
    respuesta.devResetUrl = resetUrl;
    respuesta.devExpiraMinutos = minutosExpiracion();
  }

  return respuesta;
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
  return { ok: true, message: 'Token válido' };
}

/** Confirma cambio de contrasena. Token de un solo uso; invalida anteriores; revoca sesiones. */
export async function confirmarRecuperacion(token, nuevaPassword, req) {
  const parsed = passwordSchema.safeParse(nuevaPassword);
  if (!parsed.success) {
    throw new AppError(400, 'La contraseña no cumple la política de seguridad: mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial');
  }

  const pre = await buscarTokenValido(token);
  const tokenHash = pre.tokenHash;
  const usuarioId = pre.usuarioId;
  const passwordHash = await hashPassword(parsed.data);

  await prisma.$transaction(async (tx) => {
    const registro = await tx.recuperacionPassword.findUnique({ where: { tokenHash } });
    if (!registro || registro.usadoEn || registro.invalidadoEn || registro.expiraEn.getTime() < Date.now()) {
      throw new AppError(400, 'Token de recuperación inválido, expirado o ya utilizado');
    }

    await tx.recuperacionPassword.update({ where: { tokenHash }, data: { usadoEn: new Date() } });
    await tx.recuperacionPassword.updateMany({
      where: { usuarioId, tokenHash: { not: tokenHash }, usadoEn: null, invalidadoEn: null },
      data: { invalidadoEn: new Date() }
    });

    // SOLO cambia contrasena + revoca sesiones. No toca correo, rol, permisos ni otros campos. No crea cuentas.
    await tx.usuario.update({ where: { id: usuarioId }, data: { passwordHash, tokenVersion: { increment: 1 } } });

    await registrarAuditoria({ usuarioId, accion: 'PASSWORD_RECUPERACION_COMPLETADA', entidad: 'USUARIO', entidadId: usuarioId, detalles: { canal: 'local' }, req, client: tx });
    await registrarAuditoria({ usuarioId, accion: 'SESIONES_REVOCADAS', entidad: 'USUARIO', entidadId: usuarioId, detalles: { motivo: 'cambio de contraseña' }, req, client: tx });
  });

  return { ok: true, message: 'Contraseña actualizada. Inicia sesión con tu contraseña nueva.' };
}
