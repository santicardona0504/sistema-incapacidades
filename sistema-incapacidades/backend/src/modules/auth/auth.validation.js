import { z } from 'zod';

export const loginSchema = z.object({
  body: z.object({
    correo: z.string().trim().email('Correo electrónico inválido').max(160),
    password: z.string().min(1, 'La contraseña es obligatoria').max(200)
  })
});

export const solicitarRecuperacionSchema = z.object({
  body: z.object({
    correo: z.string().trim().email('Correo electrónico inválido').max(160)
  })
});

export const validarTokenRecuperacionSchema = z.object({
  query: z.object({ token: z.string().trim().min(1).max(200) }),
  body: z.any().optional()
});

export const confirmarRecuperacionSchema = z.object({
  body: z.object({
    token: z.string().trim().min(1).max(200),
    password: z.string().min(1).max(200),
    passwordConfirmacion: z.string().min(1).max(200).optional()
  }).refine((d) => !d.passwordConfirmacion || d.passwordConfirmacion === d.password, { message: 'Las contraseñas no coinciden', path: ['passwordConfirmacion'] })
});
