import { AppError } from '../../utils/api-response.js';

export const ESTADOS_INCAPACIDAD = [
  'REGISTRADA',
  'TRANSCRITA',
  'COBRADA',
  'RECHAZADA',
  'PAGADA'
];

export const TRANSICIONES_PERMITIDAS = {
  REGISTRADA: ['TRANSCRITA'],
  TRANSCRITA: ['COBRADA', 'RECHAZADA'],
  COBRADA: ['PAGADA', 'RECHAZADA'],
  RECHAZADA: ['TRANSCRITA'],
  PAGADA: []
};

/**
 * Los estados operativos solo pueden alcanzarse mediante su flujo formal:
 * - TRANSCRITA: crear una radicación.
 * - COBRADA: crear un cobro.
 * - RECHAZADA: registrar un rechazo con causal.
 * - PAGADA: registrar los pagos que saldan los cobros.
 * El endpoint genérico de cambio de estado no debe saltarse esos procesos.
 */
const MOTIVOS_ESTADO_GESTIONADO = {
  TRANSCRITA: 'El estado TRANSCRITA se registra al crear una radicación',
  COBRADA: 'El estado COBRADA se registra al crear un cobro',
  RECHAZADA: 'El estado RECHAZADA solo se registra mediante el flujo formal de rechazos (causal y radicación)',
  PAGADA: 'El estado PAGADA se registra automáticamente cuando los pagos saldan los cobros'
};

export function validarCambioEstadoGenerico(estadoNuevo) {
  const motivo = MOTIVOS_ESTADO_GESTIONADO[estadoNuevo];

  if (motivo) {
    throw new AppError(400, motivo, {
      estadoSolicitado: estadoNuevo,
      flujoRequerido: true
    });
  }
}

export function validarTransicion(estadoActual, estadoNuevo) {
  if (estadoActual === estadoNuevo) {
    throw new AppError(400, `La incapacidad ya está en el estado ${estadoNuevo}`);
  }

  const permitidos = TRANSICIONES_PERMITIDAS[estadoActual] ?? [];

  if (!permitidos.includes(estadoNuevo)) {
    throw new AppError(400, `Transición no permitida: ${estadoActual} → ${estadoNuevo}`, {
      estadoActual,
      estadoNuevo,
      permitidos
    });
  }
}

export async function registrarCambioEstado(tx, datos) {
  return tx.historialEstado.create({
    data: {
      incapacidadId: datos.incapacidadId,
      estadoAnterior: datos.estadoAnterior ?? null,
      estadoNuevo: datos.estadoNuevo,
      usuarioId: datos.usuarioId,
      observaciones: datos.observaciones ?? null
    }
  });
}
