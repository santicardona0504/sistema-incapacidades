import { env } from '../../config/env.js';
import { success } from '../../utils/api-response.js';
import { firmarToken, opcionesCookie } from '../../utils/token.js';
import { autenticar, registrarSalida } from './auth.service.js';
import { solicitarRecuperacion, validarTokenRecuperacion, confirmarRecuperacion } from './password-recovery.service.js';
import { toUsuarioDto } from '../usuarios/usuario.dto.js';

export async function login(req, res, next) {
  try {
    const usuario = await autenticar(req.validated.body, req);
    const token = firmarToken(usuario);

    res.cookie(env.JWT_COOKIE_NAME, token, opcionesCookie());

    return success(res, { usuario }, 'Inicio de sesión exitoso');
  } catch (error) {
    return next(error);
  }
}

export async function me(req, res, next) {
  try {
    const usuario = toUsuarioDto(req.usuario);
    return success(res, { usuario }, 'Perfil obtenido');
  } catch (error) {
    return next(error);
  }
}

export async function logout(req, res, next) {
  try {
    await registrarSalida(req);
    const opciones = { ...opcionesCookie() };
    delete opciones.maxAge;

    res.clearCookie(env.JWT_COOKIE_NAME, opciones);

    return success(res, null, 'Cierre de sesión exitoso');
  } catch (error) {
    return next(error);
  }
}

export async function recuperarSolicitar(req, res, next) {
  try {
    const resultado = await solicitarRecuperacion(req.validated.body.correo, req);
    // En desarrollo se devuelve un enlace local temporal para copiar manualmente.
    // En produccion devResetUrl es siempre null. No se imprime token en logs.
    return success(res, { devResetUrl: resultado.devResetUrl ?? null, devExpiraMinutos: resultado.devExpiraMinutos ?? null }, resultado.message);
  } catch (error) {
    return next(error);
  }
}

export async function recuperarValidar(req, res, next) {
  try {
    const token = req.validated.query.token ?? req.validated.body?.token;
    const resultado = await validarTokenRecuperacion(token);
    return success(res, null, resultado.message);
  } catch (error) {
    return next(error);
  }
}

export async function recuperarConfirmar(req, res, next) {
  try {
    const { token, password } = req.validated.body;
    const resultado = await confirmarRecuperacion(token, password, req);
    return success(res, null, resultado.message);
  } catch (error) {
    return next(error);
  }
}
