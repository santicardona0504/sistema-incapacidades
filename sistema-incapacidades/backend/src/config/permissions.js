export const PERMISOS = [
  { clave: 'ENTIDADES_VER', descripcion: 'Consultar entidades EPS y ARL' },
  { clave: 'ENTIDADES_CREAR', descripcion: 'Registrar entidades EPS y ARL' },
  { clave: 'ENTIDADES_EDITAR', descripcion: 'Editar entidades EPS y ARL' },
  { clave: 'ENTIDADES_DESACTIVAR', descripcion: 'Activar o desactivar entidades EPS y ARL' },
  { clave: 'USUARIOS_VER', descripcion: 'Consultar usuarios' },
  { clave: 'USUARIOS_CREAR', descripcion: 'Crear usuarios' },
  { clave: 'USUARIOS_EDITAR', descripcion: 'Editar usuarios' },
  { clave: 'USUARIOS_DESACTIVAR', descripcion: 'Desactivar usuarios' },
  { clave: 'ROLES_VER', descripcion: 'Consultar roles' },
  { clave: 'PERMISOS_VER', descripcion: 'Consultar permisos' },
  { clave: 'PERMISOS_ASIGNAR', descripcion: 'Asignar permisos a roles' },
  { clave: 'EMPLEADOS_VER', descripcion: 'Consultar empleados' },
  { clave: 'EMPLEADOS_CREAR', descripcion: 'Registrar empleados' },
  { clave: 'EMPLEADOS_EDITAR', descripcion: 'Editar empleados' },
  { clave: 'EMPLEADOS_DESACTIVAR', descripcion: 'Activar o desactivar empleados' },
  { clave: 'INCAPACIDADES_VER', descripcion: 'Consultar incapacidades' },
  { clave: 'INCAPACIDADES_CREAR', descripcion: 'Registrar incapacidades' },
  { clave: 'INCAPACIDADES_EDITAR', descripcion: 'Editar incapacidades' },
  { clave: 'DOCUMENTOS_VER', descripcion: 'Consultar documentos' },
  { clave: 'DOCUMENTOS_SUBIR', descripcion: 'Adjuntar documentos' },
  { clave: 'DOCUMENTOS_DESCARGAR', descripcion: 'Descargar documentos' },
  { clave: 'RADICACIONES_VER', descripcion: 'Consultar radicaciones' },
  { clave: 'RADICACIONES_CREAR', descripcion: 'Registrar radicaciones' },
  { clave: 'HISTORIAL_VER', descripcion: 'Consultar historial de estados' },
  { clave: 'COBROS_VER', descripcion: 'Consultar cobros' },
  { clave: 'COBROS_CREAR', descripcion: 'Registrar cobros' },
  { clave: 'PAGOS_VER', descripcion: 'Consultar pagos' },
  { clave: 'PAGOS_CREAR', descripcion: 'Registrar pagos' },
  { clave: 'CONCILIACIONES_VER', descripcion: 'Consultar conciliaciones' },
  { clave: 'CONCILIACIONES_CONSOLIDAR', descripcion: 'Consolidar conciliaciones' },
  { clave: 'CONCILIACIONES_VALIDAR', descripcion: 'Validar conciliaciones' },
  { clave: 'ALERTAS_VER', descripcion: 'Consultar alertas' },
  { clave: 'REPORTES_VER', descripcion: 'Consultar y exportar reportes' },
  { clave: 'AUDITORIA_VER', descripcion: 'Consultar bitácora de auditoría' }
];

const TODAS = PERMISOS.map((permiso) => permiso.clave);

/**
 * Matriz de permisos por rol.
 *
 * Regla de separación por área:
 * - Gestión Humana tramita incapacidades, radicaciones, documentos y alertas.
 * - Administración de Personal administra empleados, datos laborales y entidades.
 * - Tesorería registra cobros y pagos, sin conciliar ni editar incapacidades.
 * - Contabilidad consulta movimientos y concilia/valida, sin registrar pagos.
 * - Consulta solo lee información autorizada.
 *
 * Esta matriz es la fuente de verdad para la sincronización de catálogos.
 */
export const PERMISOS_POR_ROL = {
  ADMINISTRADOR: TODAS,
  GESTION_HUMANA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'INCAPACIDADES_CREAR',
    'INCAPACIDADES_EDITAR',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_SUBIR',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'RADICACIONES_CREAR',
    'HISTORIAL_VER',
    'ALERTAS_VER',
    'REPORTES_VER'
  ],
  ADMINISTRACION_PERSONAL: [
    'ENTIDADES_VER',
    'ENTIDADES_CREAR',
    'ENTIDADES_EDITAR',
    'ENTIDADES_DESACTIVAR',
    'EMPLEADOS_VER',
    'EMPLEADOS_CREAR',
    'EMPLEADOS_EDITAR',
    'EMPLEADOS_DESACTIVAR',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'REPORTES_VER'
  ],
  TESORERIA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'COBROS_VER',
    'COBROS_CREAR',
    'PAGOS_VER',
    'PAGOS_CREAR',
    'ALERTAS_VER',
    'REPORTES_VER'
  ],
  CONTABILIDAD: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'COBROS_VER',
    'PAGOS_VER',
    'CONCILIACIONES_VER',
    'CONCILIACIONES_CONSOLIDAR',
    'CONCILIACIONES_VALIDAR',
    'REPORTES_VER'
  ],
  CONSULTA: [
    'ENTIDADES_VER',
    'EMPLEADOS_VER',
    'INCAPACIDADES_VER',
    'DOCUMENTOS_VER',
    'DOCUMENTOS_DESCARGAR',
    'RADICACIONES_VER',
    'HISTORIAL_VER',
    'REPORTES_VER'
  ]
};

/**
 * Permisos que habilitan cada tipo de reporte. Se usa para que cada área solo
 * pueda consultar/exportar los reportes de su competencia.
 */
export const PERMISOS_POR_REPORTE = {
  incapacidades: ['INCAPACIDADES_VER'],
  'cobros-pendientes': ['COBROS_VER'],
  'pagos-realizados': ['PAGOS_VER'],
  'pagos-pendientes': ['PAGOS_VER'],
  rechazadas: ['INCAPACIDADES_VER'],
  prolongadas: ['ALERTAS_VER'],
  conciliaciones: ['CONCILIACIONES_VER']
};

export function puedeVerReporte(tipo, permisos = []) {
  const requeridos = PERMISOS_POR_REPORTE[tipo];
  if (!requeridos) return false;
  return requeridos.some((clave) => permisos.includes(clave));
}
