import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

/**
 * Recuperacion segura de contrasena SIN SMTP / sin correo.
 * Se ejecuta SOLO contra BD AISLADA:
 *   PASSWORD_RECOVERY_TEST_DATABASE_URL=postgresql://...@localhost:5432/<bd_aislada>
 * Si no esta definida, se OMITE. Usuarios FICTICIOS solo en BD aislada. Nunca
 * usa/modifica/elimina datos del entorno habitual. No borra registros.
 * No imprime tokens ni contrasenas. No se envia ningun correo.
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

let sufijo;
let rolAdminId;
let rolConsultaId;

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

/** Solicita recuperacion (sin inyeccion de correo) y devuelve el token del enlace local de desarrollo. */
async function solicitarYObtenerToken(correo) {
  const r = await solicitarRecuperacion(correo, {});
  assert.equal(r.ok, true);
  assert.ok(!('token' in r), 'no se devuelve un campo token suelto');
  assert.ok(r.devResetUrl, 'en desarrollo se expone un enlace local temporal para copiar');
  return extraerTokenDeResetUrl(r.devResetUrl);
}

before(async () => {
  if (!TEST_DB) return;
  process.env.DATABASE_URL = TEST_DB;
  delete process.env.NODE_ENV; // no forzar produccion en las pruebas de token
  process.env.PASSWORD_RECOVERY_DEV_LINK = '1';
  const { PrismaClient } = await import('@prisma/client');
  prisma = new PrismaClient();
  const svc = await import('../src/modules/auth/password-recovery.service.js');
  solicitarRecuperacion = svc.solicitarRecuperacion;
  validarTokenRecuperacion = svc.validarTokenRecuperacion;
  confirmarRecuperacion = svc.confirmarRecuperacion;
  ({ autenticar } = await import('../src/modules/auth/auth.service.js'));
  ({ firmarToken } = await import('../src/utils/token.js'));
  ({ requireAuth } = await import('../src/middlewares/auth.middleware.js'));

  sufijo = `${Date.now()}`;
  const admin = await prisma.rol.findUnique({ where: { nombre: 'ADMINISTRADOR' } });
  const consulta = await prisma.rol.findUnique({ where: { nombre: 'CONSULTA' } });
  rolAdminId = admin.id; rolConsultaId = consulta.id;
});

after(async () => { if (prisma) await prisma.$disconnect(); });

prueba('1. correo registrado: respuesta generica + enlace local temporal (sin SMTP, sin imprimir token, hash en BD)', async () => {
  const u = await crearUsuario();
  const r = await solicitarRecuperacion(u.correo, {});
  assert.equal(r.ok, true);
  assert.ok(!('token' in r));
  assert.ok(r.devResetUrl && r.devResetUrl.includes('/restablecer?token='));
  const token = extraerTokenDeResetUrl(r.devResetUrl);
  assert.ok(token && token.length >= 16);
  const enBd = await prisma.recuperacionPassword.findMany({ where: { usuarioId: u.id } });
  assert.equal(enBd.length, 1);
  assert.ok(enBd[0].tokenHash && enBd[0].tokenHash !== token);
  assert.ok(!JSON.stringify(enBd).includes(token), 'solo se guarda el hash');
  const diffMin = (enBd[0].expiraEn.getTime() - Date.now()) / 60000;
  assert.ok(diffMin > 15 && diffMin <= 20.5, `expira ~20 min (${diffMin})`);
  assert.equal((await prisma.usuario.findUnique({ where: { id: u.id } })).correo, u.correo, 'correo no modificado');
});

prueba('2. correo no registrado: misma respuesta generica, sin enlace, sin token, sin revelar', async () => {
  const r = await solicitarRecuperacion(`noexiste.${sufijo}@prueba.local`, {});
  assert.equal(r.ok, true);
  assert.ok(!r.devResetUrl, 'sin cuenta no hay enlace');
  assert.ok(!('token' in r));
  assert.equal(r.message, 'Si el correo corresponde a una cuenta activa, podrás restablecer tu contraseña con el enlace temporal.');
});

prueba('produccion NO expone el enlace local (proteccion del token)', async () => {
  const u = await crearUsuario();
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const r = await solicitarRecuperacion(u.correo, {});
  assert.equal(r.ok, true);
  assert.equal(r.devResetUrl, undefined, 'en produccion no se expone el token');
  assert.ok(!JSON.stringify(r).includes('token='));
  process.env.NODE_ENV = prev;
});

prueba('3. token valido', async () => {
  const u = await crearUsuario();
  const token = await solicitarYObtenerToken(u.correo);
  assert.equal((await validarTokenRecuperacion(token)).ok, true);
});

prueba('4. token vencido rechazado', async () => {
  const u = await crearUsuario();
  const token = await solicitarYObtenerToken(u.correo);
  const { createHash } = await import('node:crypto');
  const hash = createHash('sha256').update(token).digest('hex');
  await prisma.recuperacionPassword.update({ where: { tokenHash: hash }, data: { expiraEn: new Date(Date.now() - 1000) } });
  await assert.rejects(() => validarTokenRecuperacion(token), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {}), (e) => e.statusCode === 400);
});

prueba('5. token de un solo uso: reutilizacion rechazada', async () => {
  const u = await crearUsuario();
  const token = await solicitarYObtenerToken(u.correo);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  await assert.rejects(() => confirmarRecuperacion(token, 'Otra.Clave.2026!x', {}), (e) => e.statusCode === 400);
  await assert.rejects(() => validarTokenRecuperacion(token), (e) => e.statusCode === 400);
});

prueba('6. token incorrecto rechazado', async () => {
  await assert.rejects(() => validarTokenRecuperacion('no-es-un-token'), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion('no-es-un-token', 'Nueva.Clave.2026!x', {}), (e) => e.statusCode === 400);
});

prueba('7. cambio exitoso de contrasena con politica de seguridad + no toca otros campos', async () => {
  const u = await crearUsuario();
  const token = await solicitarYObtenerToken(u.correo);
  await assert.rejects(() => confirmarRecuperacion(token, 'debil', {}), (e) => e.statusCode === 400);
  await assert.rejects(() => confirmarRecuperacion(token, 'sinmayuscula.2026!x', {}), (e) => e.statusCode === 400);
  const r = await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  assert.equal(r.ok, true);
  const despues = await prisma.usuario.findUnique({ where: { id: u.id } });
  assert.ok(despues.passwordHash.startsWith('$2'));
  assert.equal(despues.correo, u.correo); assert.equal(despues.rolId, u.rolId); assert.equal(despues.activo, true);
});

prueba('8. inicio de sesion con contrasena nueva', async () => {
  const u = await crearUsuario();
  const token = await solicitarYObtenerToken(u.correo);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  const dto = await autenticar({ correo: u.correo, password: 'Nueva.Clave.2026!x' }, {});
  assert.equal(dto.correo, u.correo);
});

prueba('9. contrasena anterior rechazada', async () => {
  const u = await crearUsuario({ password: 'Clave.Antigua.2026!x' });
  const token = await solicitarYObtenerToken(u.correo);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  await assert.rejects(() => autenticar({ correo: u.correo, password: 'Clave.Antigua.2026!x' }, {}), (e) => e.statusCode === 401);
});

prueba('10. sesiones anteriores invalidadas tras cambio de contrasena', async () => {
  const u = await crearUsuario();
  const antes = await prisma.usuario.findUnique({ where: { id: u.id }, include: { rol: { include: { permisos: { include: { permiso: true } } } } } });
  const sesionPrevia = firmarToken(antes);
  const token = await solicitarYObtenerToken(u.correo);
  await confirmarRecuperacion(token, 'Nueva.Clave.2026!x', {});
  let nextErr = null;
  await new Promise((resolve) => requireAuth({ cookies: { incapacidades_token: sesionPrevia }, headers: {} }, {}, (e) => { nextErr = e; resolve(); }));
  assert.ok(nextErr && nextErr.statusCode === 401, 'sesion anterior revocada -> 401');
});

prueba('11. proteccion contra solicitudes repetidas: nueva solicitud invalida anteriores', async () => {
  const u = await crearUsuario();
  const token1 = await solicitarYObtenerToken(u.correo);
  const token2 = await solicitarYObtenerToken(u.correo);
  await assert.rejects(() => validarTokenRecuperacion(token1), (e) => e.statusCode === 400);
  assert.equal((await validarTokenRecuperacion(token2)).ok, true);
});

prueba('12. recuperacion de cuenta Administrador', async () => {
  const u = await crearUsuario({ rol: 'ADMINISTRADOR' });
  const token = await solicitarYObtenerToken(u.correo);
  await confirmarRecuperacion(token, 'Admin.Nueva.2026!x', {});
  const dto = await autenticar({ correo: u.correo, password: 'Admin.Nueva.2026!x' }, {});
  assert.equal(dto.rol.nombre, 'ADMINISTRADOR');
  assert.equal(dto.permisos.length, 34);
  assert.equal(await prisma.usuario.count({ where: { correo: u.correo } }), 1, 'no crea otro administrador');
});
