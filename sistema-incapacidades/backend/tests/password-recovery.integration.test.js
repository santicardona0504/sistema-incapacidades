import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

/**
 * Recuperacion segura de contrasena (Part A).
 * Se ejecuta SOLO contra una base de datos AISLADA:
 *   PASSWORD_RECOVERY_TEST_DATABASE_URL=postgresql://...@localhost:5432/<bd_aislada>
 * Si no esta definida, se OMITE. Crea usuarios FICTICIOS solo en esa BD aislada.
 * Nunca usa, modifica ni elimina datos del entorno habitual. No borra registros.
 * No imprime tokens ni contrasenas. El correo se intercepta (stub) en memoria.
 */

const TEST_DB = process.env.PASSWORD_RECOVERY_TEST_DATABASE_URL;
const prueba = (nombre, fn) => test(nombre, { skip: !TEST_DB }, fn);

let prisma;
let solicitarRecuperacion;
let validarTokenRecuperacion;
let confirmarRecuperacion;
let autenticar;
let firmarToken;
let requireAuth;
let enviarCorreoRecuperacion;

let sufijo;
let rolAdminId;
let rolConsultaId;

// Captura de correo en memoria (no se envia, no se imprime, no se guarda token en BD salvo su hash).
let correos = [];
const enviarCorreoStub = async (payload) => { correos.push(payload); };

function extraerTokenDeResetUrl(resetUrl) {
  return new URL(resetUrl).searchParams.get('token');
}

async function crearUsuario({ rol = 'CONSULTA', password = 'Clave.Antigua.2026!x', nombre = 'Prueba Recuperacion' } = {}) {
  const correo = `recup.${randomBytes(6).toString('hex')}.${sufijo}@prueba.local`;
  const rolId = rol === 'ADMINISTRADOR' ? rolAdminId : rolConsultaId;
  const { hashPassword } = await import('../src/utils/password.js');
  const usuario = await prisma.usuario.create({
    data: { nombre, correo, passwordHash: await hashPassword(password), rolId, activo: true }
  });
  return { ...usuario, _claveOriginal: password };
}

before(async () => {
  if (!TEST_DB) return;
  process.env.DATABASE_URL = TEST_DB; // aislada
  const { PrismaClient } = await import('@prisma/client');
  prisma = new PrismaClient();
  const svc = await import('../src/modules/auth/password-recovery.service.js');
  solicitarRecuperacion = svc.solicitarRecuperacion;
  validarTokenRecuperacion = svc.validarTokenRecuperacion;
  confirmarRecuperacion = svc.confirmarRecuperacion;
  ({ autenticar } = await import('../src/modules/auth/auth.service.js'));
  ({ firmarToken } = await import('../src/utils/token.js'));
  ({ requireAuth } = await import('../src/middlewares/auth.middleware.js'));
  ({ enviarCorreoRecuperacion } = await import('../src/utils/mailer.js'));

  sufijo = `${Date.now()}`;
  const admin = await prisma.rol.findUnique({ where: { nombre: 'ADMINISTRADOR' } });
  const consulta = await prisma.rol.findUnique({ where: { nombre: 'CONSULTA' } });
  rolAdminId = admin.id; rolConsultaId = consulta.id;
});

after(async () => { if (prisma) await prisma.$disconnect(); });

// 1. Solicitud con correo registrado
prueba('1. correo registrado: respuesta generica + correo con token (no revela en HTTP, no imprime)', async () => {
  const u = await crearUsuario();
  correos = [];
  const r = await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  assert.equal(r.ok, true);
  assert.ok(!('token' in r));
  assert.equal(correos.length, 1);
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  assert.ok(token && token.length >= 16);
  // solo se guarda el HASH del token, nunca el original
  const enBd = await prisma.recuperacionPassword.findMany({ where: { usuarioId: u.id } });
  assert.equal(enBd.length, 1);
  assert.ok(enBd[0].tokenHash && enBd[0].tokenHash !== token);
  assert.ok(!JSON.stringify(enBd).includes(token));
  // expiracion ~20 min
  const diffMin = (enBd[0].expiraEn.getTime() - Date.now()) / 60000;
  assert.ok(diffMin > 15 && diffMin <= 20.5, `expira ~20 min (${diffMin})`);
  // correo no se modifica
  assert.equal((await prisma.usuario.findUnique({ where: { id: u.id } })).correo, u.correo);
});

// 2. Solicitud con correo no registrado
prueba('2. correo no registrado: misma respuesta generica, sin correo, sin token, sin revelar', async () => {
  correos = [];
  const r = await solicitarRecuperacion(`noexiste.${sufijo}@prueba.local`, {}, { enviarCorreo: enviarCorreoStub });
  assert.equal(r.ok, true);
  assert.equal(correos.length, 0);
  assert.ok(!('token' in r));
  assert.equal(r.message, 'Si el correo corresponde a una cuenta activa, recibirás instrucciones para restablecer tu contraseña.');
});

// 3. Token valido
prueba('3. token valido', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  const v = await validarTokenRecuperacion(token);
  assert.equal(v.ok, true);
});

// 4. Token vencido
prueba('4. token vencido rechazado', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  // forzar expiracion en BD aislada
  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256').update(token).digest('hex');
  await prisma.recuperacionPassword.update({ where: { tokenHash: hash }, data: { expiraEn: new Date(Date.now() - 1000) } });
  await assert.rejects(() => validarTokenRecuperacion(token), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {}), (e) => e.statusCode === 400);
});

// 5. Token utilizado anteriormente
prueba('5. token de un solo uso: reutilizacion rechazada', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  await assert.rejects(() => confirmarRecuperacion(token, 'Otra.Clave.2026!x', {}), (e) => e.statusCode === 400);
  await assert.rejects(() => validarTokenRecuperacion(token), (e) => e.statusCode === 400);
});

// 6. Token incorrecto
prueba('6. token incorrecto rechazado', async () => {
  await assert.rejects(() => validarTokenRecuperacion('no-es-un-token'), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion('no-es-un-token', 'Nueva.Clave.2026!x', {}), (e) => e.statusCode === 400);
});

// 7. Cambio exitoso de contrasena + politica
prueba('7. cambio exitoso de contrasena con politica de seguridad', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  // politica incumplida
  await assert.rejects(() => confirmarRecuperacion(token, 'debil', {}), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion(token, 'sinmayuscula.2026!x', {}), (e) => e.statusCode === 400);
  // exitoso
  const r = await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  assert.equal(r.ok, true);
  const hashAntes = (await prisma.usuario.findUnique({ where: { id: u.id } })).passwordHash;
  assert.ok(hashAntes.startsWith('$2')); // bcrypt
  // correo/rol no se tocan
  const despues = await prisma.usuario.findUnique({ where: { id: u.id } });
  assert.equal(despues.correo, u.correo); assert.equal(despues.rolId, u.rolId); assert.equal(despues.activo, true);
});

// 8. Login con contrasena nueva
prueba('8. inicio de sesion con contrasena nueva', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  const dto = await autenticar({ correo: u.correo, password: 'Nueva.Clave.2026!x' }, {});
  assert.equal(dto.correo, u.correo);
});

// 9. Rechazo de contrasena anterior
prueba('9. contrasena anterior rechazada', async () => {
  const u = await crearUsuario({ password: 'Clave.Antigua.2026!x' });
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  await assert.rejects(() => autenticar({ correo: u.correo, password: 'Clave.Antigua.2026!x' }, {}), (e) => e.statusCode === 401);
});

// 10. Invalidacion de sesiones anteriores
prueba('10. sesiones anteriores invalidadas tras cambio de contrasena', async () => {
  const u = await crearUsuario();
  // token de sesion emitido ANTES del cambio (con tokenVersion actual)
  const antes = await prisma.usuario.findUnique({ where: { id: u.id }, include: { rol: { include: { permisos: { include: { permiso: true } } } } } });
  const sesionPrevia = firmarToken(antes);

  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});

  // token previo ya no pasa requireAuth
  let nextErr = null;
  await new Promise((resolve) => requireAuth({ cookies: { incapacidades_token: sesionPrevia }, headers: {} }, {}, (e) => { nextErr = e; resolve(); }));
  assert.ok(nextErr && nextErr.statusCode === 401, 'sesion anterior revocada -> 401');
});

// 11. Proteccion contra solicitudes repetidas (invalida anteriores)
prueba('11. nueva solicitud invalida tokens anteriores', async () => {
  const u = await crearUsuario();
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token1 = extraerTokenDeResetUrl(correos[0].resetUrl);
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token2 = extraerTokenDeResetUrl(correos[1].resetUrl);
  // token1 invalidado
  await assert.rejects(() => validarTokenRecuperacion(token1), (e) => e.statusCode === 400);
  // token2 valido
  assert.equal((await validarTokenRecuperacion(token2)).ok, true);
});

// 12. Recuperacion de cuenta con rol Administrador
prueba('12. recuperacion de cuenta Administrador', async () => {
  const u = await crearUsuario({ rol: 'ADMINISTRADOR' });
  correos = [];
  await solicitarRecuperacion(u.correo, {}, { enviarCorreo: enviarCorreoStub });
  const token = extraerTokenDeResetUrl(correos[0].resetUrl);
  await confirmarRecuperacion(token, 'Admin.Nueva.2026!x', {});
  const dto = await autenticar({ correo: u.correo, password: 'Admin.Nueva.2026!x' }, {});
  assert.equal(dto.rol.nombre, 'ADMINISTRADOR');
  assert.equal(dto.permisos.length, 34); // sigue admin completo
  // no crea otro admin
  assert.ok((await prisma.usuario.count({ where: { correo: u.correo } })) === 1);
});

// SMTP no configurado: error controlado, sin revelar token, sin revelar si existe
prueba('SMTP no configurado -> error controlado, no revela token, no revela registrado', async () => {
  const u = await crearUsuario();
  const prev = process.env.SMTP_HOST; delete process.env.SMTP_HOST;
  // sin inyeccion: usa enviarCorreoRecuperacion real que exige SMTP_HOST
  await assert.rejects(() => solicitarRecuperacion(u.correo, {}), (e) => e.statusCode === 503);
  // no se deja ningun token UTILIZABLE (no se revela; no se borra registro)
  assert.equal(await prisma.recuperacionPassword.count({ where: { usuarioId: u.id, usadoEn: null, invalidadoEn: null } }), 0);
  if (prev !== undefined) process.env.SMTP_HOST = prev;
});
