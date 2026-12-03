import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  CORS_ORIGIN: z.string().url(),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('8h'),
  JWT_COOKIE_NAME: z.string().default('incapacidades_token'),
  DOCUMENT_STORAGE_PATH: z.string().default('../storage/documentos'),
  MAX_FILE_SIZE_MB: z.coerce.number().int().positive().default(10),
  // Recuperacion de contrasena SIN correo (enlace local temporal). No SMTP.
  // En produccion no se expone el enlace. Desarrollo puede desactivar con PASSWORD_RECOVERY_DEV_LINK=0.

  PASSWORD_RECOVERY_DEV_LINK: z.string().optional(),
  PASSWORD_RESET_TOKEN_MINUTES: z.coerce.number().int().positive().default(20),
  // Base publica del frontend para construir el enlace de recuperacion.
  FRONTEND_URL: z.string().default('http://localhost:5173')
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(`Variables de entorno inválidas: ${parsed.error.message}`);
}

export const env = parsed.data;
