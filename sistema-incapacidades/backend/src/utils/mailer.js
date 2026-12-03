import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AppError } from './api-response.js';

let transporte = null;

function obtenerTransporte() {
  if (!env.SMTP_HOST) {
    throw new AppError(503, 'El servicio de correo no está configurado (SMTP_HOST). No es posible enviar la recuperación.');
  }

  if (!transporte) {
    transporte = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT ?? 587,
      secure: env.SMTP_SECURE ?? false,
      ...(env.SMTP_USER || env.SMTP_PASS
        ? { auth: { user: env.SMTP_USER ?? '', pass: env.SMTP_PASS ?? '' } }
        : {})
    });
  }

  return transporte;
}

function escaparHtml(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

/**
 * Envia el correo de recuperacion por SMTP. NO imprime ni registra el token ni
 * la contrasena; el token solo va en el cuerpo del correo al destinatario.
 */
export async function enviarCorreoRecuperacion({ to, nombre, resetUrl, expiraMinutos = 20 }) {
  const transporte = obtenerTransporte();
  const nombreSeguro = escaparHtml(nombre);
  const urlSegura = escaparHtml(resetUrl);

  const asunto = 'Recuperación de contraseña - Sistema de Gestión de Incapacidades';
  const texto =
    `Hola ${nombre ?? ''},\n\n` +
    `Recibimos una solicitud para restablecer tu contraseña.\n` +
    `Abre este enlace en los próximos ${expiraMinutos} minutos:\n${resetUrl}\n\n` +
    `Si no solicitaste este cambio, ignora este correo; tu contraseña no cambiará.\n`;
  const html =
    `<p>Hola ${nombreSeguro},</p>` +
    `<p>Recibimos una solicitud para restablecer tu contraseña.</p>` +
    `<p><a href="${urlSegura}">Restablecer contraseña</a> (válido ${expiraMinutos} minutos).</p>` +
    `<p>Si no solicitaste este cambio, ignora este correo; tu contraseña no cambiará.</p>`;

  await transporte.sendMail({
    from: env.SMTP_FROM,
    to,
    subject: asunto,
    text: texto,
    html
  });
}
