// Configuracion del menu lateral.
// Cada item declara el permiso requerido; Layout filtra segun los permisos del usuario.
export const NAVEGACION = [
  {
    titulo: 'Principal',
    items: [
      { a: '/', texto: 'Dashboard', permiso: 'INCAPACIDADES_VER', icono: 'D', exacto: true }
    ]
  },
  {
    titulo: 'Gestión',
    items: [
      { a: '/empleados', texto: 'Empleados', permiso: 'EMPLEADOS_VER', icono: 'E' },
      { a: '/entidades', texto: 'Entidades EPS/ARL', permiso: 'ENTIDADES_VER', icono: 'ES' },
      { a: '/incapacidades', texto: 'Incapacidades', permiso: 'INCAPACIDADES_VER', icono: 'I' },
      { a: '/radicaciones', texto: 'Radicaciones', permiso: 'RADICACIONES_VER', icono: 'R' },
      { a: '/documentos', texto: 'Documentos', permiso: 'DOCUMENTOS_VER', icono: 'D' },
      { a: '/historial', texto: 'Historial', permiso: 'HISTORIAL_VER', icono: 'H' }
    ]
  },
  {
    titulo: 'Cobros y pagos',
    items: [
      { a: '/cobros', texto: 'Cobros', permiso: 'COBROS_VER', icono: 'C' },
      { a: '/pagos', texto: 'Pagos', permiso: 'PAGOS_VER', icono: 'P' },
      { a: '/conciliaciones', texto: 'Conciliaciones', permiso: 'CONCILIACIONES_VER', icono: 'C' },
      { a: '/alertas', texto: 'Alertas', permiso: 'ALERTAS_VER', icono: 'A' }
    ]
  },
  {
    titulo: 'Administración',
    items: [
      { a: '/reportes', texto: 'Reportes', permiso: 'REPORTES_VER', icono: 'R' },
      { a: '/auditoria', texto: 'Auditoría', permiso: 'AUDITORIA_VER', icono: 'A' },
      { a: '/usuarios', texto: 'Usuarios', permiso: 'USUARIOS_VER', icono: 'U' },
      { a: '/roles', texto: 'Roles y permisos', permiso: 'ROLES_VER', icono: 'RP' }
    ]
  }
];

/**
 * Filtra las secciones del menu dejando solo los items autorizados
 * y ocultando secciones vacias.
 * @param {(permiso:string)=>boolean} tienePermiso
 */
export function seccionesVisibles(tienePermiso) {
  return NAVEGACION
    .map((seccion) => ({ ...seccion, items: seccion.items.filter((item) => tienePermiso(item.permiso)) }))
    .filter((seccion) => seccion.items.length > 0);
}
