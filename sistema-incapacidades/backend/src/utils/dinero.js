export function aNumero(valor) {
  if (valor === null || valor === undefined) return 0;
  return Math.round(Number(valor) * 100) / 100;
}

export function enRangoValido(valor) {
  return aNumero(valor) > 0 && aNumero(valor) <= 999999999999.99;
}

/**
 * Un pago es válido si es mayor que cero y no supera el saldo pendiente.
 * Se compara con dos decimales para evitar errores de punto flotante.
 */
export function pagoDentroDeSaldo(valorPagado, saldoPendiente) {
  const pago = aNumero(valorPagado);
  const saldo = aNumero(saldoPendiente);
  return pago > 0 && pago <= saldo;
}
