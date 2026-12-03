/**
 * Normaliza los parámetros de paginación de cualquier listado.
 * El límite se acota a 100 para evitar consultas desproporcionadas.
 */
export function normalizarPaginacion(filtros = {}, total = 0) {
  const pagina = Math.max(1, Math.floor(Number(filtros.pagina) || 1));
  const limite = Math.max(1, Math.min(100, Math.floor(Number(filtros.limite) || 20)));
  const totalRegistros = Math.max(0, Math.floor(Number(total) || 0));

  return {
    total: totalRegistros,
    pagina,
    limite,
    totalPaginas: Math.ceil(totalRegistros / limite),
    offset: (pagina - 1) * limite
  };
}
