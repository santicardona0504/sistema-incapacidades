import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { failure } from '../../utils/api-response.js';
import { requireAuth, optionalAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { loginSchema, solicitarRecuperacionSchema, validarTokenRecuperacionSchema, confirmarRecuperacionSchema } from './auth.validation.js';
import * as controller from './auth.controller.js';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => failure(res, 429, 'Demasiados intentos. Intenta nuevamente más tarde.')
});

export const authRoutes = Router();

authRoutes.post('/login', loginLimiter, validate(loginSchema), controller.login);
authRoutes.get('/me', requireAuth, controller.me);
authRoutes.post('/logout', optionalAuth, controller.logout);

const recoveryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => failure(res, 429, 'Demasiadas solicitudes. Intenta nuevamente más tarde.')
});

// Recuperación de contraseña (pública, limitada, respuesta genérica).
authRoutes.post('/recuperar', recoveryLimiter, validate(solicitarRecuperacionSchema), controller.recuperarSolicitar);
authRoutes.get('/recuperar/validar', recoveryLimiter, validate(validarTokenRecuperacionSchema), controller.recuperarValidar);
authRoutes.post('/recuperar/confirmar', recoveryLimiter, validate(confirmarRecuperacionSchema), controller.recuperarConfirmar);