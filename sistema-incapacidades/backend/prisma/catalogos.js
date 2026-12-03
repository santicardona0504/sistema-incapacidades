import { PERMISOS, PERMISOS_POR_ROL } from '../src/config/permissions.js';

export const DESCRIPCIONES_ROL = {
  ADMINISTRADOR: 'Supervisión total del sistema; las operaciones diarias corresponden a cada área',
  GESTION_HUMANA: 'Registro y trámite de incapacidades, radicaciones, documentos, alertas y reportes del área',
  ADMINISTRACION_PERSONAL: 'Administración de empleados, datos laborales, entidades EPS/ARL y consulta de incapacidades',
  TESORERIA: 'Gestión de cobros, pagos, saldos y reportes financieros',
  CONTABILIDAD: 'Consulta financiera, conciliación y validación contable',
  CONSULTA: 'Consulta de información autorizada sin permisos de modificación'
};

/**
 * Asegura que existan los permisos, los roles y las relaciones rol/permiso.
 *
 * A partir de esta versión, la matriz `PERMISOS_POR_ROL` es la fuente de verdad
 * para los seis roles del sistema: la sincronización agrega los permisos
 * faltantes y retira los que ya no corresponden al rol. Solo se modifican las
 * filas de `roles_permisos`; nunca se eliminan usuarios, roles ni permisos.
 *
 * Los roles adicionales creados desde la interfaz no se tocan.
 */
export async function asegurarCatalogos(tx) {
  for (const permiso of PERMISOS) {
    await tx.permiso.upsert({
      where: { clave: permiso.clave },
      update: { descripcion: permiso.descripcion },
      create: permiso
    });
  }

  for (const [nombre, descripcion] of Object.entries(DESCRIPCIONES_ROL)) {
    await tx.rol.upsert({
      where: { nombre },
      update: { descripcion },
      create: { nombre, descripcion }
    });
  }

  const permisos = await tx.permiso.findMany({ select: { id: true, clave: true } });
  const permisosPorClave = new Map(permisos.map((permiso) => [permiso.clave, permiso.id]));

  for (const [nombre, claves] of Object.entries(PERMISOS_POR_ROL)) {
    const rol = await tx.rol.findUnique({ where: { nombre } });
    if (!rol) continue;

    const idsDeseados = [
      ...new Set(
        claves
          .map((clave) => permisosPorClave.get(clave))
          .filter((permisoId) => permisoId !== undefined)
      )
    ];

    // Retira únicamente las asignaciones que no pertenecen a la matriz.
    if (idsDeseados.length === 0) {
      await tx.rolPermiso.deleteMany({ where: { rolId: rol.id } });
    } else {
      await tx.rolPermiso.deleteMany({
        where: { rolId: rol.id, permisoId: { notIn: idsDeseados } }
      });
    }

    const asignados = await tx.rolPermiso.findMany({
      where: { rolId: rol.id },
      select: { permisoId: true }
    });
    const idsAsignados = new Set(asignados.map((registro) => registro.permisoId));

    const faltantes = idsDeseados
      .filter((permisoId) => !idsAsignados.has(permisoId))
      .map((permisoId) => ({ rolId: rol.id, permisoId }));

    if (faltantes.length > 0) {
      await tx.rolPermiso.createMany({ data: faltantes, skipDuplicates: true });
    }
  }
}
