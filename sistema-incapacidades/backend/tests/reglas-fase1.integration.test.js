import test, { before } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Pruebas de integración de la Fase 1.
 *
 * Requieren un backend en ejecución y una base de datos AISLADA de pruebas.
 * - API_URL (por defecto http://localhost:4000)
 * - API_ADMIN_CORREO / API_ADMIN_PASSWORD de un administrador activo
 * - PRUEBAS_ESCRITURA=1 para crear los registros necesarios
 *
 * Si falta configuración o el backend no responde, las pruebas se marcan como
 * omitidas; nunca se reportan como exitosas sin haberse ejecutado.
 *
 * Las pruebas crean datos (no los eliminan) y por eso deben apuntar a una BD
 * de pruebas, no a producción.
 */

const BASE_URL = process.env.API_URL ?? 'http://localhost:4000';
const CORREO_ADMIN = process.env.API_ADMIN_CORREO;
const CLAVE_ADMIN = process.env.API_ADMIN_PASSWORD;
const PERMITIR_ESCRITURA = process.env.PRUEBAS_ESCRITURA === '1';
const REGISTROS_M1 = Number(process.env.PRUEBAS_M1_REGISTROS ?? 105);

let cookieAdmin = '';
let motivoOmision = '';

function omitir(contexto) {
  contexto.skip(motivoOmision || 'Prueba de integración no configurada');
  return true;
}

async function peticion(ruta, { metodo = 'GET', cuerpo, cookie = cookieAdmin, cabeceras = {} } = {}) {
  const opciones = { method: metodo, headers: { ...cabeceras } };
  if (cookie) opciones.headers.Cookie = cookie;
  if (cuerpo !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(cuerpo);
  }
  return fetch(`${BASE_URL}${ruta}`, opciones);
}

async function json(respuesta) {
  return respuesta.json();
}

async function crearEntidad(sufijo) {
  const respuesta = await peticion('/api/entidades', {
    metodo: 'POST',
    cuerpo: { nit: `NIT-${sufijo}`, nombre: `Entidad QA ${sufijo}`, tipo: 'EPS' }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 201, JSON.stringify(datos));
  return datos.data;
}

async function crearEmpleado(sufijo) {
  const respuesta = await peticion('/api/empleados', {
    metodo: 'POST',
    cuerpo: {
      identificacion: `CC-${sufijo}`,
      nombres: 'Empleado',
      apellidos: `QA ${sufijo}`,
      cargo: 'Analista',
      area: 'Calidad'
    }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 201, JSON.stringify(datos));
  return datos.data;
}

async function crearIncapacidad(empleadoId, entidadId, sufijo) {
  const respuesta = await peticion('/api/incapacidades', {
    metodo: 'POST',
    cuerpo: {
      empleadoId,
      entidadId,
      tipo: 'INCAPACIDAD_TEMPORAL',
      origen: 'COMUN',
      fechaInicio: '2026-01-01',
      fechaFin: '2026-01-05',
      fechaRecepcion: '2026-01-06',
      observaciones: `Creada por prueba ${sufijo}`
    }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 201, JSON.stringify(datos));
  return datos.data;
}

async function crearRadicacion(incapacidadId, entidadId, sufijo) {
  const respuesta = await peticion(`/api/radicaciones/incapacidad/${incapacidadId}`, {
    metodo: 'POST',
    cuerpo: {
      entidadId,
      fechaTranscripcion: '2026-01-07',
      numeroRadicado: `RAD-${sufijo}`,
      responsable: 'Responsable QA'
    }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 201, JSON.stringify(datos));
  return datos.data;
}

async function crearCobro(incapacidadId, radicacionId, sufijo, valor = 1000) {
  const respuesta = await peticion('/api/cobros', {
    metodo: 'POST',
    cuerpo: {
      incapacidadId,
      radicacionId,
      numeroSolicitud: `SOL-${sufijo}`,
      fechaSolicitud: '2026-01-08',
      valorReconocido: valor
    }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 201, JSON.stringify(datos));
  return datos.data;
}

async function crearPago(cobroId, entidadId, valor, sufijo = '') {
  return peticion('/api/pagos', {
    metodo: 'POST',
    cuerpo: {
      cobroId,
      entidadId,
      fechaPago: '2026-01-09',
      valorPagado: valor,
      referencia: `REF-${Date.now()}-${sufijo}`
    }
  });
}

async function cadenaRadicada(sufijo) {
  const entidad = await crearEntidad(sufijo);
  const empleado = await crearEmpleado(sufijo);
  const incapacidad = await crearIncapacidad(empleado.id, entidad.id, sufijo);
  const radicacion = await crearRadicacion(incapacidad.id, entidad.id, sufijo);
  return { entidad, empleado, incapacidad, radicacion };
}

before(async () => {
  if (!CORREO_ADMIN || !CLAVE_ADMIN) {
    motivoOmision = 'Configura API_ADMIN_CORREO y API_ADMIN_PASSWORD para ejecutar las pruebas de integración';
    return;
  }

  try {
    const salud = await fetch(`${BASE_URL}/api/health`);
    if (!salud.ok) {
      motivoOmision = `El backend no está disponible en ${BASE_URL}`;
      return;
    }
  } catch {
    motivoOmision = `El backend no está disponible en ${BASE_URL}`;
    return;
  }

  const login = await peticion('/api/auth/login', {
    metodo: 'POST',
    cookie: '',
    cuerpo: { correo: CORREO_ADMIN, password: CLAVE_ADMIN }
  });

  if (login.status !== 200) {
    motivoOmision = 'No fue posible autenticar al administrador de pruebas';
    return;
  }

  const valores = login.headers.getSetCookie?.() ?? [];
  cookieAdmin = valores.length > 0
    ? valores.map((valor) => valor.split(';')[0]).join('; ')
    : (login.headers.get('set-cookie') ?? '').split(';')[0];

  if (!cookieAdmin) {
    motivoOmision = 'La respuesta de login no devolvió cookie de sesión';
  }
});

test('A1: la edición en REGISTRADA se permite, revalida fechas y queda auditada', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `A1-${Date.now()}`;
  // Se necesita una incapacidad REGISTRADA limpia, sin radicación.
  const entidad = await crearEntidad(sufijo);
  const empleado = await crearEmpleado(sufijo);
  const incapacidad = await crearIncapacidad(empleado.id, entidad.id, sufijo);

  const actualizada = await peticion(`/api/incapacidades/${incapacidad.id}`, {
    metodo: 'PATCH',
    cuerpo: { fechaFin: '2026-01-08', observaciones: `Editada ${sufijo}` }
  });
  const datosEdicion = await json(actualizada);
  assert.equal(actualizada.status, 200, JSON.stringify(datosEdicion));
  assert.equal(datosEdicion.data.estado, 'REGISTRADA');

  const fechasInvalidas = await peticion(`/api/incapacidades/${incapacidad.id}`, {
    metodo: 'PATCH',
    cuerpo: { fechaFin: '2025-12-01' }
  });
  assert.equal(fechasInvalidas.status, 400);

  const auditoria = await peticion(
    `/api/auditoria?entidad=INCAPACIDAD&entidadId=${incapacidad.id}&limite=20`
  );
  const datosAuditoria = await json(auditoria);
  assert.equal(auditoria.status, 200, JSON.stringify(datosAuditoria));
  const evento = datosAuditoria.data.eventos.find((item) => item.accion === 'INCAPACIDAD_EDITAR');
  assert.ok(evento, 'debe existir el evento de auditoría de edición');
  assert.ok(evento.detalles.cambios.fechaFin, 'la auditoría debe guardar el valor anterior y nuevo');
  assert.equal(evento.detalles.cambios.fechaFin.despues, '2026-01-08');
});

test('A1: no se edita una incapacidad fuera de REGISTRADA y se protege empleado/entidad', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `A1B-${Date.now()}`;
  const { incapacidad, empleado, entidad } = await cadenaRadicada(sufijo);

  const respuesta = await peticion(`/api/incapacidades/${incapacidad.id}`, {
    metodo: 'PATCH',
    cuerpo: { observaciones: 'Intento fuera de REGISTRADA' }
  });
  const datos = await json(respuesta);
  assert.equal(respuesta.status, 400, JSON.stringify(datos));
  assert.match(datos.message, /REGISTRADA/);

  const otroEmpleado = await crearEmpleado(`A1B-EMP-${Date.now()}`);
  const otroEntidad = await crearEntidad(`A1B-ENT-${Date.now()}`);

  const cambioEmpleado = await peticion(`/api/incapacidades/${incapacidad.id}`, {
    metodo: 'PATCH',
    cuerpo: { empleadoId: otroEmpleado.id }
  });
  assert.equal(cambioEmpleado.status, 400);

  const cambioEntidad = await peticion(`/api/incapacidades/${incapacidad.id}`, {
    metodo: 'PATCH',
    cuerpo: { entidadId: otroEntidad.id }
  });
  assert.equal(cambioEntidad.status, 400);

  const consulta = await peticion(`/api/incapacidades/${incapacidad.id}`);
  const actual = (await json(consulta)).data;
  assert.equal(actual.empleado.id, empleado.id);
  assert.equal(actual.entidad.id, entidad.id);
});

test('A2: acepta pagos dentro del saldo y rechaza el exceso sin afectar el cobro', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `A2-${Date.now()}`;
  const { entidad, incapacidad, radicacion } = await cadenaRadicada(sufijo);
  const cobro = await crearCobro(incapacidad.id, radicacion.id, sufijo, 1000);

  const parcial = await crearPago(cobro.id, entidad.id, 400, 'parcial');
  assert.equal(parcial.status, 201, JSON.stringify(await json(parcial)));

  const excedido = await crearPago(cobro.id, entidad.id, 700, 'excedido');
  const datosExcedido = await json(excedido);
  assert.equal(excedido.status, 400, JSON.stringify(datosExcedido));
  assert.match(datosExcedido.message, /supera el saldo/);

  const consulta = await peticion(`/api/cobros/${cobro.id}`);
  const datosCobro = (await json(consulta)).data;
  assert.equal(datosCobro.totalPagado, 400);
  assert.equal(datosCobro.saldoPendiente, 600);
  assert.equal(datosCobro.estado, 'GESTIONADO');

  const cobroInexistente = await crearPago(999999999, entidad.id, 100, 'inexistente');
  assert.equal(cobroInexistente.status, 404, 'un cobro inexistente no debe permitir pagos');
});

test('A2: dos pagos concurrentes no pueden superar juntos el valor del cobro', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `A2C-${Date.now()}`;
  const { entidad, incapacidad, radicacion } = await cadenaRadicada(sufijo);
  const cobro = await crearCobro(incapacidad.id, radicacion.id, sufijo, 1000);

  const [primero, segundo] = await Promise.all([
    crearPago(cobro.id, entidad.id, 1000, 'concurrente-1'),
    crearPago(cobro.id, entidad.id, 1000, 'concurrente-2')
  ]);

  const estados = [primero.status, segundo.status].sort();
  assert.deepEqual(estados, [201, 400], 'exactamente una de las dos solicitudes debe aceptarse');

  const consulta = await peticion(`/api/cobros/${cobro.id}`);
  const datosCobro = (await json(consulta)).data;
  assert.equal(datosCobro.totalPagado, 1000);
  assert.equal(datosCobro.saldoPendiente, 0);
  assert.equal(datosCobro.estado, 'COBRADO');

  const incapacidadFinal = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.equal(incapacidadFinal.estado, 'PAGADA');
});

test(`M1: pagina en PostgreSQL más de 100 cobros pendientes y aplica filtros`, async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `M1-${Date.now()}`;
  const { entidad, incapacidad, radicacion } = await cadenaRadicada(sufijo);

  const creados = [];
  for (let inicio = 0; inicio < REGISTROS_M1; inicio += 10) {
    const lote = Array.from({ length: Math.min(10, REGISTROS_M1 - inicio) }, (_, indice) =>
      crearCobro(incapacidad.id, radicacion.id, `${sufijo}-${inicio + indice}`, 1000)
    );
    creados.push(...(await Promise.all(lote)));
  }
  assert.equal(creados.length, REGISTROS_M1);

  const primera = await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=1`);
  const datosPrimera = await json(primera);
  assert.equal(primera.status, 200, JSON.stringify(datosPrimera));
  assert.equal(datosPrimera.data.total, REGISTROS_M1);
  assert.equal(datosPrimera.data.totalPaginas, Math.ceil(REGISTROS_M1 / 20));
  assert.equal(datosPrimera.data.cobros.length, 20);

  const ultimaPagina = Math.ceil(REGISTROS_M1 / 20);
  const ultima = await peticion(
    `/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=${ultimaPagina}`
  );
  const datosUltima = await json(ultima);
  assert.equal(datosUltima.data.total, REGISTROS_M1);
  assert.equal(
    datosUltima.data.cobros.length,
    REGISTROS_M1 - (ultimaPagina - 1) * 20
  );

  const conFiltro = await peticion(
    `/api/cobros/pendientes?entidadId=${entidad.id}&buscar=${sufijo}&limite=20&pagina=1`
  );
  const datosFiltro = await json(conFiltro);
  assert.equal(datosFiltro.data.total, REGISTROS_M1);

  const pagosPendientes = await peticion(
    `/api/pagos/pendientes?entidadId=${entidad.id}&limite=100&pagina=1`
  );
  const datosPagos = await json(pagosPendientes);
  assert.equal(datosPagos.data.total, REGISTROS_M1);
  assert.equal(datosPagos.data.cobros.length, Math.min(100, REGISTROS_M1));
  assert.equal(typeof datosPagos.data.cobros[0].saldoPendiente, 'number');

  const ids = new Set(datosPrimera.data.cobros.map((item) => item.id));
  assert.equal(ids.size, datosPrimera.data.cobros.length, 'no debe repetir registros en la página');
});

test('M2: el endpoint genérico bloquea RECHAZADA y el flujo formal conserva trazabilidad', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `M2-${Date.now()}`;
  const { entidad, incapacidad, radicacion } = await cadenaRadicada(sufijo);

  const generico = await peticion(`/api/incapacidades/${incapacidad.id}/estado`, {
    metodo: 'PATCH',
    cuerpo: { estado: 'RECHAZADA', observaciones: 'Intento por endpoint genérico' }
  });
  const datosGenerico = await json(generico);
  assert.equal(generico.status, 400, JSON.stringify(datosGenerico));
  assert.match(datosGenerico.message, /flujo formal de rechazos/);

  const sinCausal = await peticion(`/api/incapacidades/${incapacidad.id}/rechazos`, {
    metodo: 'POST',
    cuerpo: { fechaRechazo: '2026-01-10' }
  });
  assert.equal(sinCausal.status, 400, 'el rechazo formal exige causal');

  const radicaciones = (await json(await peticion(`/api/incapacidades/${incapacidad.id}/rechazos`))).data;
  assert.deepEqual(radicaciones, [], 'aún no debe existir un rechazo');

  const rechazo = await peticion(`/api/incapacidades/${incapacidad.id}/rechazos`, {
    metodo: 'POST',
    cuerpo: {
      radicacionId: radicacion.id,
      fechaRechazo: '2026-01-10',
      causal: 'Entidad rechaza por documentación incompleta',
      accionesCorrectivas: 'Completar soportes'
    }
  });
  const datosRechazo = await json(rechazo);
  assert.equal(rechazo.status, 201, JSON.stringify(datosRechazo));

  const estadoRechazada = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.equal(estadoRechazada.estado, 'RECHAZADA');

  const nuevaRadicacion = await peticion(`/api/radicaciones/incapacidad/${incapacidad.id}`, {
    metodo: 'POST',
    cuerpo: {
      entidadId: entidad.id,
      fechaTranscripcion: '2026-01-11',
      numeroRadicado: `RAD-REM-${sufijo}`,
      responsable: 'Responsable QA'
    }
  });
  const datosNueva = await json(nuevaRadicacion);
  assert.equal(nuevaRadicacion.status, 201, JSON.stringify(datosNueva));

  const estadoFinal = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.equal(estadoFinal.estado, 'TRANSCRITA');
});

test('M2: rechaza transiciones inválidas y saltos por el endpoint genérico', async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) {
    motivoOmision = 'Configura PRUEBAS_ESCRITURA=1 para ejercitar escrituras en una BD aislada';
    return omitir(contexto);
  }

  const sufijo = `M2B-${Date.now()}`;
  const entidad = await crearEntidad(sufijo);
  const empleado = await crearEmpleado(sufijo);
  const incapacidad = await crearIncapacidad(empleado.id, entidad.id, sufijo);

  for (const estado of ['COBRADA', 'PAGADA', 'TRANSCRITA', 'RECHAZADA']) {
    const respuesta = await peticion(`/api/incapacidades/${incapacidad.id}/estado`, {
      metodo: 'PATCH',
      cuerpo: { estado }
    });
    const datos = await json(respuesta);
    assert.equal(respuesta.status, 400, `${estado}: ${JSON.stringify(datos)}`);
  }

  const actual = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.equal(actual.estado, 'REGISTRADA');
});
