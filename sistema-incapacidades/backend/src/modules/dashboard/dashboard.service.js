import { prisma } from '../../utils/prisma.js';
import { aNumero } from '../../utils/dinero.js';
import { resumenCobrosPendientes, toCobroDto } from '../cobros/cobro.service.js';
import { toPagoDto } from '../pagos/pago.service.js';
import { toAlertaDto } from '../alertas/alerta.service.js';
import { ESTADO_VISIBLE } from '../conciliaciones/conciliacion.service.js';

const includeReciente = {
  empleado: { select: { id: true, identificacion: true, nombres: true, apellidos: true } },
  entidad: { select: { id: true, nombre: true, tipo: true } }
};

export async function resumenDashboard(permisos = []) {
  const verCobros = permisos.includes('COBROS_VER');
  const verPagos = permisos.includes('PAGOS_VER');
  const verConciliaciones = permisos.includes('CONCILIACIONES_VER');
  const verFinanciero = verCobros || verPagos;
  const verAlertas = permisos.includes('ALERTAS_VER');
  const verEmpleados = permisos.includes('EMPLEADOS_VER');

  const [conteos, pendientes] = await Promise.all([
    prisma.$transaction([
      prisma.incapacidad.count(),
      prisma.incapacidad.count({ where: { estado: 'TRANSCRITA' } }),
      prisma.incapacidad.count({ where: { estado: 'COBRADA' } }),
      prisma.incapacidad.count({ where: { estado: 'RECHAZADA' } }),
      prisma.incapacidad.count({ where: { estado: 'PAGADA' } }),
      prisma.pago.count(),
      prisma.pago.aggregate({ _sum: { valorPagado: true } }),
      prisma.cobro.count({ where: { estado: { notIn: ['COBRADO', 'RECHAZADO'] } } }),
      prisma.alerta.count({ where: { leida: false } }),
      prisma.alerta.count(),
      prisma.conciliacion.count(),
      prisma.conciliacion.count({ where: { estado: 'VALIDADA' } }),
      prisma.empleado.count({ where: { activo: true } })
    ]),
    verFinanciero
      ? resumenCobrosPendientes()
      : Promise.resolve({ total: 0, saldoPendiente: 0 })
  ]);

  const [
    totalIncapacidades,
    transcritas,
    cobradas,
    rechazadas,
    pagadas,
    pagosRealizados,
    totalPagos,
    cobrosEnProceso,
    alertasNoLeidas,
    totalAlertas,
    conciliaciones,
    conciliacionesValidadas,
    empleadosActivos
  ] = conteos;

  const respuesta = {
    totalIncapacidades,
    transcritas,
    cobradas,
    rechazadas,
    pagadas
  };

  if (verEmpleados) respuesta.empleadosActivos = empleadosActivos;

  if (verCobros) {
    Object.assign(respuesta, {
      cobrosPendientes: pendientes.total,
      cobrosEnProceso
    });
  }

  if (verPagos) {
    Object.assign(respuesta, {
      pagosPendientes: pendientes.saldoPendiente,
      pagosRealizados,
      totalPagosRealizados: aNumero(totalPagos._sum.valorPagado)
    });
  }

  if (verConciliaciones) {
    Object.assign(respuesta, { conciliaciones, conciliacionesValidadas });
  }

  if (verAlertas) {
    Object.assign(respuesta, { alertasNoLeidas, totalAlertas });
  }

  return respuesta;
}

export async function graficasDashboard() {
  const [porEstado, porEntidad, porOrigen, porTipo, porMes] = await Promise.all([
    prisma.incapacidad.groupBy({ by: ['estado'], _count: { _all: true } }),
    prisma.incapacidad.groupBy({ by: ['entidadId'], _count: { _all: true } }),
    prisma.incapacidad.groupBy({ by: ['origen'], _count: { _all: true } }),
    prisma.incapacidad.groupBy({ by: ['tipo'], _count: { _all: true } }),
    prisma.$queryRaw`
      SELECT to_char(date_trunc('month', fecha_inicio), 'YYYY-MM') AS mes,
             COUNT(*)::int AS total
      FROM incapacidades
      GROUP BY 1
      ORDER BY mes DESC
      LIMIT 6
    `
  ]);

  const entidades = await prisma.entidadSalud.findMany({
    select: { id: true, nombre: true, tipo: true }
  });
  const entidadesPorId = new Map(entidades.map((entidad) => [entidad.id, entidad]));

  return {
    porEstado: porEstado.map((item) => ({ estado: item.estado, total: item._count._all })),
    porEntidad: porEntidad.map((item) => ({
      entidadId: item.entidadId,
      nombre: entidadesPorId.get(item.entidadId)?.nombre ?? 'Desconocida',
      tipo: entidadesPorId.get(item.entidadId)?.tipo ?? null,
      total: item._count._all
    })),
    porOrigen: porOrigen.map((item) => ({ origen: item.origen, total: item._count._all })),
    porTipo: porTipo.map((item) => ({ tipo: item.tipo, total: item._count._all })),
    porMes
  };
}

export async function ultimosRegistrosDashboard(permisos = []) {
  const [incapacidades, pagos, cobros, alertas, conciliaciones] = await prisma.$transaction([
    prisma.incapacidad.findMany({
      include: includeReciente,
      orderBy: { creadoEn: 'desc' },
      take: 5
    }),
    prisma.pago.findMany({
      include: {
        entidad: { select: { id: true, nombre: true, tipo: true } },
        registradoPor: { select: { id: true, nombre: true } },
        soporteDocumento: { select: { id: true, nombreOriginal: true, tipo: true, mimeType: true, tamanoBytes: true } },
        cobro: {
          include: {
            incapacidad: {
              select: {
                id: true,
                codigo: true,
                estado: true,
                empleado: { select: { id: true, identificacion: true, nombres: true, apellidos: true } }
              }
            },
            radicacion: { select: { id: true, numeroRadicado: true, fechaTranscripcion: true, fechaRadicacion: true } }
          }
        }
      },
      orderBy: { creadoEn: 'desc' },
      take: 5
    }),
    prisma.cobro.findMany({
      include: {
        incapacidad: {
          select: {
            id: true,
            codigo: true,
            estado: true,
            fechaInicio: true,
            fechaFin: true,
            empleado: { select: { id: true, identificacion: true, nombres: true, apellidos: true } },
            entidad: { select: { id: true, nombre: true, tipo: true } }
          }
        },
        radicacion: {
          select: {
            id: true,
            numeroRadicado: true,
            fechaTranscripcion: true,
            fechaRadicacion: true,
            responsable: true,
            entidad: { select: { id: true, nombre: true, tipo: true } }
          }
        },
        responsable: { select: { id: true, nombre: true } },
        _count: { select: { pagos: true, gestiones: true } }
      },
      orderBy: { creadoEn: 'desc' },
      take: 5
    }),
    prisma.alerta.findMany({
      include: {
        incapacidad: {
          select: {
            id: true,
            codigo: true,
            fechaInicio: true,
            fechaFin: true,
            estado: true,
            origen: true,
            empleado: { select: { id: true, identificacion: true, nombres: true, apellidos: true, area: true } },
            entidad: { select: { id: true, nombre: true, tipo: true } }
          }
        }
      },
      orderBy: { fechaGenerada: 'desc' },
      take: 5
    }),
    prisma.conciliacion.findMany({
      select: {
        id: true,
        periodo: true,
        fechaInicio: true,
        fechaFin: true,
        estado: true,
        fechaValidacion: true,
        observaciones: true,
        creadoEn: true,
        actualizadoEn: true
      },
      orderBy: { creadoEn: 'desc' },
      take: 5
    })
  ]);

  const respuesta = {
    incapacidades: incapacidades.map((item) => ({
      id: item.id,
      codigo: item.codigo,
      estado: item.estado,
      fechaInicio: item.fechaInicio,
      empleado: item.empleado ? {
        id: item.empleado.id,
        identificacion: item.empleado.identificacion,
        nombreCompleto: `${item.empleado.nombres} ${item.empleado.apellidos}`
      } : null,
      entidad: item.entidad
    }))
  };

  if (permisos.includes('PAGOS_VER')) {
    respuesta.pagos = pagos.map((pago) => toPagoDto(pago));
  }

  if (permisos.includes('COBROS_VER')) {
    respuesta.cobros = cobros.map((cobro) => toCobroDto(cobro));
  }

  if (permisos.includes('ALERTAS_VER')) {
    respuesta.alertas = alertas.map((alerta) => toAlertaDto(alerta));
  }

  if (permisos.includes('CONCILIACIONES_VER')) {
    respuesta.conciliaciones = conciliaciones.map((conciliacion) => ({
      ...conciliacion,
      estadoVisible: ESTADO_VISIBLE[conciliacion.estado] ?? conciliacion.estado
    }));
  }

  return respuesta;
}
