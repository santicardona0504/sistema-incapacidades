/*
  Revision aditiva: recuperacion segura de contrasena + revocacion de sesiones.

  - Anade `usuarios.token_version` (default 0). Las sesiones JWT existentes
    siguen siendo validas con token_version=0; al cambiar la contrasena o
    revocar sesiones se incrementa y los tokens anteriores quedan invalidos.
  - Crea la tabla `recuperaciones_password`. Se guarda UNICAMENTE el hash
    SHA-256 del token de recuperacion, nunca el token original. Expiracion de
    20 minutos, uso unico (`usado_en`) e invalidacion de solicitudes anteriores
    (`invalidado_en`). ON DELETE CASCADE con usuarios. No se modifica ninguna
    migracion previa; no se borra ni altera ningun dato existente.
*/

ALTER TABLE "usuarios" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "recuperaciones_password" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "usado_en" TIMESTAMP(3),
    "invalidado_en" TIMESTAMP(3),
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recuperaciones_password_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recuperaciones_password_token_hash_key" ON "recuperaciones_password"("token_hash");
CREATE INDEX "recuperaciones_password_usuario_id_idx" ON "recuperaciones_password"("usuario_id");
CREATE INDEX "recuperaciones_password_expira_en_idx" ON "recuperaciones_password"("expira_en");

ALTER TABLE "recuperaciones_password" ADD CONSTRAINT "recuperaciones_password_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
