import { prisma } from '../../utils/prisma.js';
import { AppError } from '../../utils/api-response.js';
import { hashPassword } from '../../utils/password.js';
import { randomBytes } from 'node:crypto';
import { passwordSchema } from './usuario.validation.js';
import { registrarAuditoria } from '../auditoria/audit.service.js';
import { toUsuarioDto } from './usuario.dto.js';

const includeUsuario = {
  rol: {
    include: {
      permisos: { include: { permiso: true } }
    }
  }
};

function construirFiltros(filtros) {
  const where = {};

  if (filtros.activo !== undefined) {
    where.activo = filtros.activo === 'true';
  }

  if (filtros.rolId !== undefined) {
    where.rolId = filtros.rolId;
  }

  if (filtros.buscar) {
    where.OR = [
      { nombre: { contains: filtros.buscar, mode: 'insensitive' } },
      { correo: { contains: filtros.buscar, mode: 'insensitive' } }
    ];
  }

  return where;
}

export async function listarUsuarios(filtros) {
  const pagina = filtros.pagina ?? 1;
  const limite = filtros.limite ?? 20;
  const where = construirFiltros(filtros);

  const [total, usuarios] = await prisma.$transaction([
    prisma.usuario.count({ where }),
    prisma.usuario.findMany({
      where,
      include: includeUsuario,
      skip: (pagina - 1) * limite,
      take: limite,
      orderBy: { id: 'asc' }
    })
  ]);

  return {
    usuarios: usuarios.map(toUsuarioDto),
    total,
    pagina,
    limite,
    totalPaginas: Math.ceil(total / limite)
  };
}

export async function obtenerUsuario(id) {
  const usuario = await prisma.usuario.findUnique({
    where: { id },
    include: includeUsuario
  });

  if (!usuario) {
    throw new AppError(404, 'Usuario no encontrado');
  }

  return toUsuarioDto(usuario);
}

async function validarCorreoDisponible(correo, idExcluido) {
  const existente = await prisma.usuario.findUnique({ where: { correo } });

  if (existente && existente.id !== idExcluido) {
    throw new AppError(409, 'El correo ya está registrado');
  }
}

async function validarRol(rolId) {
  const rol = await prisma.rol.findUnique({ where: { id: rolId } });

  if (!rol) {
    throw new AppError(404, 'Rol no encontrado');
  }
}

export async function crearUsuario(datos, req) {
  await validarCorreoDisponible(datos.correo);
  await validarRol(datos.rolId);

  const passwordHash = await hashPassword(datos.password);

  const usuario = await prisma.$transaction(async (tx) => {
    const creado = await tx.usuario.create({
      data: {
        nombre: datos.nombre,
        correo: datos.correo,
        passwordHash,
        rolId: datos.rolId,
        activo: datos.activo
      },
      include: includeUsuario
    });

    await registrarAuditoria({
      usuarioId: req.usuario.id,
      accion: 'USUARIO_CREAR',
      entidad: 'USUARIO',
      entidadId: creado.id,
      req,
      client: tx
    });

    return creado;
  });

  return toUsuarioDto(usuario);
}

export async function editarUsuario(id, datos, req) {
  const usuario = await prisma.usuario.findUnique({ where: { id } });

  if (!usuario) {
    throw new AppError(404, 'Usuario no encontrado');
  }

  if (req.usuario?.id === id) {
    if (datos.rolId !== undefined && Number(datos.rolId) !== usuario.rolId) {
      throw new AppError(403, 'No puedes cambiar tu propio rol');
    }
    if (datos.activo === false) {
      throw new AppError(403, 'No puedes desactivar tu propio usuario');
    }
  }

  if (datos.correo) {
    await validarCorreoDisponible(datos.correo, id);
  }

  if (datos.rolId) {
    await validarRol(datos.rolId);
  }

  const actualizado = await prisma.$transaction(async (tx) => {
    const resultado = await tx.usuario.update({
      where: { id },
      data: {
        ...(datos.nombre !== undefined ? { nombre: datos.nombre } : {}),
        ...(datos.correo !== undefined ? { correo: datos.correo } : {}),
        ...(datos.rolId !== undefined ? { rolId: datos.rolId } : {}),
        ...(datos.activo !== undefined ? { activo: datos.activo } : {}),
        ...(datos.password ? { passwordHash: await hashPassword(datos.password), tokenVersion: { increment: 1 } } : {})
      },
      include: includeUsuario
    });

    await registrarAuditoria({
      usuarioId: req.usuario.id,
      accion: 'USUARIO_EDITAR',
      entidad: 'USUARIO',
      entidadId: id,
      detalles: { campos: Object.keys(datos) },
      req,
      client: tx
    });

    return resultado;
  });

  return toUsuarioDto(actualizado);
}

export async function desactivarUsuario(id, req) {
  const usuario = await prisma.usuario.findUnique({ where: { id } });

  if (!usuario) {
    throw new AppError(404, 'Usuario no encontrado');
  }

  if (req.usuario?.id === id) {
    throw new AppError(403, 'No puedes desactivar tu propio usuario');
  }

  const actualizado = await prisma.$transaction(async (tx) => {
    const resultado = await tx.usuario.update({
      where: { id },
      data: { activo: false, tokenVersion: { increment: 1 } },
      include: includeUsuario
    });

    await registrarAuditoria({
      usuarioId: req.usuario.id,
      accion: 'USUARIO_DESACTIVAR',
      entidad: 'USUARIO',
      entidadId: id,
      req,
      client: tx
    });

    return resultado;
  });

  return toUsuarioDto(actualizado);
}

/**
 * Restablece la contraseña de UNA cuenta individual (requiere permiso USUARIOS_EDITAR, aplicado en ruta).
 * Si se pasa password la valida contra la política; si no, genera una temporal aleatoria.
 * bcrypt + tokenVersion++ (revoca sesiones anteriores). No cambia correo, rol, permisos ni otros campos.
 * No crea/elimina usuarios. No revela la contraseña en logs. La contraseña temporal se devuelve UNA SOLA VEZ.
 */
export async function resetPassword(id, datos, req) {
  const usuario = await prisma.usuario.findUnique({ where: { id } });

  if (!usuario) {
    throw new AppError(404, 'Usuario no encontrado');
  }

  let password = datos?.password;
  let temporal = false;

  if (password !== undefined) {
    const parsed = passwordSchema.safeParse(password);
    if (!parsed.success) {
      throw new AppError(400, 'La contraseña no cumple la política de seguridad: mínimo 8, mayúscula, minúscula, número y carácter especial');
    }
    password = parsed.data;
  } else {
    // Contraseña temporal segura; se muestra una sola vez y NO se registra.
    password = `Aa1!${randomBytes(18).toString('base64url')}`;
    temporal = true;
  }

  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    await tx.usuario.update({ where: { id }, data: { passwordHash, tokenVersion: { increment: 1 } } });
    await registrarAuditoria({
      usuarioId: req.usuario.id,
      accion: 'PASSWORD_ADMIN_RESET',
      entidad: 'USUARIO',
      entidadId: id,
      detalles: { temporal, sesionesRevocadas: true },
      req,
      client: tx
    });
  });

  return {
    id,
    correo: usuario.correo,
    rol: usuario.rolId,
    sesionesRevocadas: true,
    temporal,
    // temporalPassword se devuelve SOLO una vez y nunca se guarda/loguea.
    ...(temporal ? { temporalPassword: password } : {})
  };
}
