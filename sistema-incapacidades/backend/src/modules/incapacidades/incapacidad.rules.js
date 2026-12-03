import { AppError } from '../../utils/api-response.js';

export const ESTADOS_EDITABLES = ['REGISTRADA'];

const CAMPOS_AUDITABLES = [
  'empleadoId',
  'entidadId',
  'tipo',
  'origen',
  'fechaInicio',
  'fechaFin',
  'fechaRecepcion',
  'observaciones'
];

function normalizarValor(campo, valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;

  if (['fechaInicio', 'fechaFin', 'fechaRecepcion'].includes(campo)) {
    const fecha = valor instanceof Date ? valor : new Date(valor);
    return Number.isNaN(fecha.getTime()) ? String(valor) : fecha.toISOString().slice(0, 10);
  }

  if (['empleadoId', 'entidadId'].includes(campo)) {
    return Number(valor);
  }

  return valor;
}

/**
 * Valida si una incapacidad admite edición de datos.
 * - Solo se edita en estado REGISTRADA.
 * - Si ya existen radicaciones, no se permite cambiar empleado ni entidad.
 */
export function validarEdicionPermitida(actual, datos, { tieneRadicaciones = false } = {}) {
  if (!ESTADOS_EDITABLES.includes(actual.estado)) {
    throw new AppError(
      400,
      `Solo se puede editar una incapacidad en estado REGISTRADA. Estado actual: ${actual.estado}`,
      {
        estadoActual: actual.estado,
        estadosPermitidos: ESTADOS_EDITABLES
      }
    );
  }

  const cambiaEmpleado = datos.empleadoId !== undefined
    && normalizarValor('empleadoId', datos.empleadoId) !== normalizarValor('empleadoId', actual.empleadoId);

  const cambiaEntidad = datos.entidadId !== undefined
    && normalizarValor('entidadId', datos.entidadId) !== normalizarValor('entidadId', actual.entidadId);

  if (tieneRadicaciones && (cambiaEmpleado || cambiaEntidad)) {
    throw new AppError(
      400,
      'No se puede cambiar el empleado ni la entidad porque la incapacidad ya tiene radicaciones asociadas',
      {
        tieneRadicaciones: true,
        cambiaEmpleado,
        cambiaEntidad
      }
    );
  }

  return { cambiaEmpleado, cambiaEntidad };
}

/**
 * Devuelve únicamente los campos que realmente cambian, con su valor
 * anterior y nuevo normalizado para poder auditarlos.
 */
export function calcularCambios(actual, datos) {
  const cambios = {};

  for (const campo of CAMPOS_AUDITABLES) {
    if (datos[campo] === undefined) continue;

    const antes = normalizarValor(campo, actual[campo]);
    const despues = normalizarValor(campo, datos[campo]);

    if (antes !== despues) {
      cambios[campo] = { antes, despues };
    }
  }

  return cambios;
}
