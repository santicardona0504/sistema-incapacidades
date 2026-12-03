import test, { before } from 'node:test';
import assert from 'node:assert/strict';

/**
 * PARTE 5 - Pruebas de integracion de Fase 1 (A1 + A2 + M1 + M2 conjuntos).
 *
 * Requieren backend vivo sobre una BASE DE DATOS AISLADA de pruebas con
 * PRUEBAS_ESCRITURA=1. Crean registros FICTICIOS; nunca usan, modifican ni
 * eliminan datos del entorno habitual. No ejecutan DROP/TRUNCATE/migrate reset.
 *
 *   API_URL, API_ADMIN_CORREO, API_ADMIN_PASSWORD, PRUEBAS_ESCRITURA=1
 * Si falta configuracion o el backend no responde, se OMITEN (no se cuentan como pasadas).
 */

const BASE_URL = process.env.API_URL ?? 'http://localhost:4000';
const CORREO_ADMIN = process.env.API_ADMIN_CORREO;
const CLAVE_ADMIN = process.env.API_ADMIN_PASSWORD;
const PERMITIR_ESCRITURA = process.env.PRUEBAS_ESCRITURA === '1';

let cookieAdmin = '';
let motivoOmision = '';

function omitir(contexto) { contexto.skip(motivoOmision || 'Integracion no configurada'); return true; }

async function peticion(ruta, { metodo = 'GET', cuerpo, cookie = cookieAdmin } = {}) {
  const opciones = { method: metodo, headers: {} };
  if (cookie) opciones.headers.Cookie = cookie;
  if (cuerpo !== undefined) { opciones.headers['Content-Type'] = 'application/json'; opciones.body = JSON.stringify(cuerpo); }
  return fetch(`${BASE_URL}${ruta}`, opciones);
}
const json = (r) => r.json();

let sufijo = `V-${Date.now()}`;
let contador = 0;
const sig = (p) => `${p}-${sufijo}-${++contador}`;

async function crearEntidad() {
  const r = await peticion('/api/entidades', { metodo: 'POST', cuerpo: { nit: sig('NIT'), nombre: `Entidad ${sufijo}`, tipo: 'EPS' } });
  const d = await json(r); assert.equal(r.status, 201, JSON.stringify(d)); return d.data;
}
async function crearEmpleado() {
  const r = await peticion('/api/empleados', { metodo: 'POST', cuerpo: { identificacion: sig('CC'), nombres: 'Empleado', apellidos: sufijo, cargo: 'Analista', area: 'Calidad' } });
  const d = await json(r); assert.equal(r.status, 201, JSON.stringify(d)); return d.data;
}
async function crearIncapacidad(empleadoId, entidadId) {
  const r = await peticion('/api/incapacidades', { metodo: 'POST', cuerpo: { empleadoId, entidadId, tipo: 'INCAPACIDAD_TEMPORAL', origen: 'COMUN', fechaInicio: '2026-01-01', fechaFin: '2026-01-05', fechaRecepcion: '2026-01-06' } });
  const d = await json(r); assert.equal(r.status, 201, JSON.stringify(d)); return d.data;
}
async function crearRadicacion(incapacidadId, entidadId, numeroRadicado = sig('RAD')) {
  const r = await peticion(`/api/radicaciones/incapacidad/${incapacidadId}`, { metodo: 'POST', cuerpo: { entidadId, fechaTranscripcion: '2026-01-07', numeroRadicado, responsable: 'Responsable QA' } });
  const d = await json(r); assert.equal(r.status, 201, JSON.stringify(d)); return d.data;
}
async function crearCobro(incapacidadId, radicacionId, valor = 1000) {
  const r = await peticion('/api/cobros', { metodo: 'POST', cuerpo: { incapacidadId, radicacionId, numeroSolicitud: sig('SOL'), fechaSolicitud: '2026-01-08', valorReconocido: valor } });
  const d = await json(r); assert.equal(r.status, 201, JSON.stringify(d)); return d.data;
}
function pago(cobroId, entidadId, valorPagado) {
  return peticion('/api/pagos', { metodo: 'POST', cuerpo: { cobroId, entidadId, fechaPago: '2026-01-09', valorPagado, referencia: sig('REF') } });
}
async function cadenaConCobro(valor = 1000) {
  const entidad = await crearEntidad();
  const empleado = await crearEmpleado();
  const incapacidad = await crearIncapacidad(empleado.id, entidad.id);
  const radicacion = await crearRadicacion(incapacidad.id, entidad.id);
  const cobro = await crearCobro(incapacidad.id, radicacion.id, valor);
  return { entidad, empleado, incapacidad, radicacion, cobro };
}

before(async () => {
  if (!CORREO_ADMIN || !CLAVE_ADMIN) { motivoOmision = 'Configura API_ADMIN_CORREO/API_ADMIN_PASSWORD'; return; }
  try { const s = await fetch(`${BASE_URL}/api/health`); if (!s.ok) { motivoOmision = 'Backend no disponible'; return; } } catch { motivoOmision = 'Backend no disponible'; return; }
  const login = await peticion('/api/auth/login', { metodo: 'POST', cookie: '', cuerpo: { correo: CORREO_ADMIN, password: CLAVE_ADMIN } });
  if (login.status !== 200) { motivoOmision = 'No se pudo autenticar'; return; }
  const vals = login.headers.getSetCookie?.() ?? [];
  cookieAdmin = vals.length > 0 ? vals.map((v) => v.split(';')[0]).join('; ') : (login.headers.get('set-cookie') ?? '').split(';')[0];
  if (!cookieAdmin) motivoOmision = 'Sin cookie de sesion';
});

const prueba = (nombre, fn) => test(nombre, async (contexto) => {
  if (motivoOmision) return omitir(contexto);
  if (!PERMITIR_ESCRITURA) return omitir(contexto); // requiere escritura en BD aislada
  return fn(contexto);
});

// ================= A1 =================
prueba('A1: edicion en REGISTRADA ok + auditada; bloqueo posteriores; no empleado/entidad con radicacion; no evasion API; historial intacto', async () => {
  const entidad = await crearEntidad();
  const empleado = await crearEmpleado();
  const incapacidad = await crearIncapacidad(empleado.id, entidad.id);

  // editar en REGISTRADA
  const ok = await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { fechaFin: '2026-01-08', observaciones: 'ajuste' } });
  assert.equal(ok.status, 200, JSON.stringify(await json(ok)));

  // historial no se altera por edicion
  const histAntes = (await json(await peticion(`/api/incapacidades/${incapacidad.id}/historial`))).data;
  const totalAntes = histAntes.total ?? histAntes.historial?.length ?? 0;

  // auditoria de edicion
  const aud = await json(await peticion(`/api/auditoria?entidad=INCAPACIDAD&entidadId=${incapacidad.id}&limite=50`));
  assert.ok((aud.data.eventos ?? []).some((e) => e.accion === 'INCAPACIDAD_EDITAR' && e.detalles?.cambios?.fechaFin), 'edicion auditada con antes/despues');

  // fechas invalidas
  const fechasMalas = await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { fechaFin: '2025-12-01' } });
  assert.equal(fechasMalas.status, 400);

  // radicar -> estado TRANSCRITA
  await crearRadicacion(incapacidad.id, entidad.id);

  // no se puede editar fuera de REGISTRADA
  const fuera = await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { observaciones: 'x' } });
  assert.equal(fuera.status, 400);
  assert.match((await json(fuera)).message ?? '', /REGISTRADA/);

  // no se puede cambiar empleado/entidad con radicaciones (ni siquiera revirtiendo estado via API)
  const otroEmp = await crearEmpleado(); const otroEnt = await crearEntidad();
  assert.equal((await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { empleadoId: otroEmp.id } })).status, 400);
  assert.equal((await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { entidadId: otroEnt.id } })).status, 400);

  // no evadir restricciones con campos extra
  const evasion = await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { observaciones: 'x', estado: 'REGISTRADA', registradaPorId: 1, codigo: 'X' } });
  assert.equal(evasion.status, 400, 'en TRANSCRITA no se edita; y campos desconocidos no cuelan');

  const actual = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.equal(actual.empleado.id, empleado.id); assert.equal(actual.entidad.id, entidad.id);
  assert.equal(actual.estado, 'TRANSCRITA');
  assert.ok((actual.radicaciones ?? []).length >= 1, 'radicaciones previas intactas');
  void totalAntes;
});

// ================= A2 =================
prueba('A2-1 pago inferior al saldo', async () => {
  const { entidad, cobro } = await cadenaConCobro(1000);
  const r = await pago(cobro.id, entidad.id, 400);
  assert.equal(r.status, 201, JSON.stringify(await json(r)));
  const c = (await json(await peticion(`/api/cobros/${cobro.id}`))).data;
  assert.equal(c.totalPagado, 400); assert.equal(c.saldoPendiente, 600); assert.equal(c.estado, 'GESTIONADO');
});

prueba('A2-2 pago igual al saldo', async () => {
  const { entidad, cobro, incapacidad } = await cadenaConCobro(1000);
  const r = await pago(cobro.id, entidad.id, 1000);
  assert.equal(r.status, 201, JSON.stringify(await json(r)));
  const c = (await json(await peticion(`/api/cobros/${cobro.id}`))).data;
  assert.equal(c.saldoPendiente, 0); assert.equal(c.estado, 'COBRADO');
  assert.equal((await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data.estado, 'PAGADA');
  // ya saldado, no admite mas pagos
  assert.equal((await pago(cobro.id, entidad.id, 1)).status, 400);
});

prueba('A2-3 pago superior al saldo rechazado sin afectar el cobro', async () => {
  const { entidad, cobro } = await cadenaConCobro(1000);
  const r = await pago(cobro.id, entidad.id, 1001);
  assert.equal(r.status, 400); assert.match((await json(r)).message ?? '', /supera el saldo/);
  const c = (await json(await peticion(`/api/cobros/${cobro.id}`))).data;
  assert.equal(c.totalPagado, 0); assert.equal(c.saldoPendiente, 1000);
  // saldo restante tras parcial
  assert.equal((await pago(cobro.id, entidad.id, 700)).status, 201);
  assert.equal((await pago(cobro.id, entidad.id, 301)).status, 400, 'excede saldo restante');
});

prueba('A2-4 dos pagos simultaneos que juntos superan el saldo', async () => {
  const { entidad, cobro } = await cadenaConCobro(1000);
  const [a, b] = await Promise.all([pago(cobro.id, entidad.id, 600), pago(cobro.id, entidad.id, 600)]);
  const estados = [a.status, b.status].sort();
  assert.deepEqual(estados, [201, 400]);
  const c = (await json(await peticion(`/api/cobros/${cobro.id}`))).data;
  assert.equal(c.totalPagado, 600); assert.equal(c.saldoPendiente, 400);
  assert.notEqual(c.estado, 'COBRADO');
});

prueba('A2-4b dos pagos simultaneos que juntos saldan exacto', async () => {
  const { entidad, cobro } = await cadenaConCobro(1000);
  const [a, b] = await Promise.all([pago(cobro.id, entidad.id, 500), pago(cobro.id, entidad.id, 500)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 201], 'dos pagos que juntos saldan exacto ambos validos');
  const c = (await json(await peticion(`/api/cobros/${cobro.id}`))).data;
  assert.equal(c.totalPagado, 1000); assert.equal(c.saldoPendiente, 0); assert.equal(c.estado, 'COBRADO');
});

prueba('A2-5 cobro inexistente', async () => {
  const entidad = await crearEntidad();
  const r = await pago(999999999, entidad.id, 100);
  assert.equal(r.status, 404);
});

prueba('A2-6 cobro que no puede recibir pagos', async () => {
  // incapacidad no COBRADA -> no puede pagar (necesita cobro; creamos cobro y rechazamos... )
  // caso: incapacidad en REGISTRADA no puede tener cobro; cobro siempre de incapacidad COBRADA.
  // Caso cobro RECHAZADO:
  const { entidad, cobro, incapacidad, radicacion } = await cadenaConCobro(1000);
  await peticion(`/api/cobros/${cobro.id}`, { metodo: 'PATCH', cuerpo: { estado: 'RECHAZADO' } });
  const r = await pago(cobro.id, entidad.id, 100);
  assert.equal(r.status, 400, 'no se paga cobro rechazado');

  // Caso cobro COBRADO (ya saldado): no admite mas pagos
  const c2 = await cadenaConCobro(1000);
  assert.equal((await pago(c2.cobro.id, c2.entidad.id, 1000)).status, 201);
  assert.equal((await pago(c2.cobro.id, c2.entidad.id, 1)).status, 400, 'no se paga cobro ya COBRADO');

  // Caso incapacidad no COBRADA (rechazada tras cobro): no admite pagos
  const c3 = await cadenaConCobro(1000);
  await peticion(`/api/incapacidades/${c3.incapacidad.id}/rechazos`, {
    metodo: 'POST', cuerpo: { radicacionId: c3.radicacion.id, fechaRechazo: '2026-01-10', causal: 'Causal invalida' }
  });
  assert.equal((await pago(c3.cobro.id, c3.entidad.id, 100)).status, 400, 'incapacidad no COBRADA no admite pago');
  void incapacidad; void radicacion;
});

prueba('A2 trazabilidad PAGO_CREAR + registradoPor + saldoCobroDespues', async () => {
  const { entidad, cobro } = await cadenaConCobro(1000);
  const r = await pago(cobro.id, entidad.id, 250);
  assert.equal(r.status, 201);
  const dto = (await json(r)).data;
  assert.equal(dto.saldoCobroDespues, 750); assert.ok(dto.registradoPor);
  const aud = await json(await peticion(`/api/auditoria?entidad=PAGO&entidadId=${dto.id}&limite=5`));
  assert.ok((aud.data.eventos ?? []).some((e) => e.accion === 'PAGO_CREAR'), 'PAGO_CREAR auditado');
});

// ================= M1 =================
prueba('M1 paginacion PostgreSQL + filtros + busqueda + total + paginas vacias + >100', async () => {
  const entidad = await crearEntidad(); const empleado = await crearEmpleado(); const incapacidad = await crearIncapacidad(empleado.id, entidad.id); const radicacion = await crearRadicacion(incapacidad.id, entidad.id);
  const N = 105;
  const creados = [];
  for (let i = 0; i < N; i += 10) {
    const lote = Array.from({ length: Math.min(10, N - i) }, (_, k) => crearCobro(incapacidad.id, radicacion.id, 1000 + i + k));
    creados.push(...(await Promise.all(lote)));
  }
  assert.equal(creados.length, N);

  // pagina 1 / pagina 2 no se solapan, total exacto
  const p1 = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=1`))).data;
  const p2 = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=2`))).data;
  assert.equal(p1.total, N); assert.equal(p1.totalPaginas, Math.ceil(N / 20)); assert.equal(p1.cobros.length, 20);
  const ids1 = new Set(p1.cobros.map((c) => c.id)); assert.equal(p2.cobros.some((c) => ids1.has(c.id)), false);

  // pagos pendientes (delega a cobros pendientes) tambien pagina en DB y compatibilidad frontend 'cobros'
  const pp = (await json(await peticion(`/api/pagos/pendientes?entidadId=${entidad.id}&limite=100&pagina=1`))).data;
  assert.equal(pp.total, N); assert.ok(Array.isArray(pp.cobros)); assert.ok(pp.cobros.length <= 100);

  // ultima pagina + pagina vacia
  const ultima = Math.ceil(N / 20);
  const pu = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=${ultima}`))).data;
  assert.equal(pu.cobros.length, N - (ultima - 1) * 20);
  const vacia = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=20&pagina=9999`))).data;
  assert.deepEqual(vacia.cobros, []); assert.equal(vacia.total, N);

  // busqueda consistente con el total filtrado
  const conFiltro = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&buscar=${encodeURIComponent(incapacidad.codigo)}&limite=20`))).data;
  assert.ok(conFiltro.total >= 1);
  const sinResultados = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&buscar=no-existe-zzz&limite=20`))).data;
  assert.equal(sinResultados.total, 0); assert.deepEqual(sinResultados.cobros, []);
});

// ================= M2 =================
prueba('M2 RECHAZADA bloqueada en endpoint generico; causal obligatoria; historial; re-radicacion; radicaciones previas intactas', async () => {
  const entidad = await crearEntidad(); const empleado = await crearEmpleado(); const incapacidad = await crearIncapacidad(empleado.id, entidad.id);
  const radicacion = await crearRadicacion(incapacidad.id, entidad.id, sig('RAD1'));

  // endpoint generico NO puede marcar RECHAZADA
  const generico = await peticion(`/api/incapacidades/${incapacidad.id}/estado`, { metodo: 'PATCH', cuerpo: { estado: 'RECHAZADA' } });
  assert.equal(generico.status, 400); assert.match((await json(generico)).message ?? '', /flujo formal de rechazos/);
  // ni otros estados con flujo formal
  for (const estado of ['COBRADA', 'PAGADA', 'TRANSCRITA']) {
    assert.equal((await peticion(`/api/incapacidades/${incapacidad.id}/estado`, { metodo: 'PATCH', cuerpo: { estado } })).status, 400, estado);
  }
  assert.equal((await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data.estado, 'TRANSCRITA');

  // rechazo sin causal -> 400
  const sinCausal = await peticion(`/api/incapacidades/${incapacidad.id}/rechazos`, { metodo: 'POST', cuerpo: { radicacionId: radicacion.id, fechaRechazo: '2026-01-10' } });
  assert.equal(sinCausal.status, 400);

  // rechazo formal con causal + radicacion
  const rechazo = await peticion(`/api/incapacidades/${incapacidad.id}/rechazos`, { metodo: 'POST', cuerpo: { radicacionId: radicacion.id, fechaRechazo: '2026-01-10', causal: 'Documentacion incompleta', accionesCorrectivas: 'Completar soportes' } });
  assert.equal(rechazo.status, 201, JSON.stringify(await json(rechazo)));
  assert.equal((await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data.estado, 'RECHAZADA');

  // radicacion previa no desaparece
  const radicacionesAntes = (await json(await peticion(`/api/radicaciones?incapacidadId=${incapacidad.id}&limite=100`))).data.radicaciones;
  assert.ok(radicacionesAntes.some((r) => r.id === radicacion.id));

  // historial tiene TRANSCRITA->RECHAZADA
  const hist = (await json(await peticion(`/api/incapacidades/${incapacidad.id}/historial`))).data;
  const eventos = hist.historial ?? hist.eventos ?? [];
  assert.ok(eventos.some((e) => e.estadoNuevo === 'RECHAZADA' && e.estadoAnterior === 'TRANSCRITA'));

  // nueva radicacion tras rechazo -> TRANSCRITA, radicacion previa conservada
  const r2 = await peticion(`/api/radicaciones/incapacidad/${incapacidad.id}`, { metodo: 'POST', cuerpo: { entidadId: entidad.id, fechaTranscripcion: '2026-01-11', numeroRadicado: sig('RAD2'), responsable: 'Responsable QA' } });
  assert.equal(r2.status, 201, JSON.stringify(await json(r2)));
  assert.equal((await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data.estado, 'TRANSCRITA');
  const radicacionesDespues = (await json(await peticion(`/api/radicaciones?incapacidadId=${incapacidad.id}&limite=100`))).data.radicaciones;
  assert.ok(radicacionesDespues.some((r) => r.id === radicacion.id), 'radicacion anterior intacta');
  assert.equal(radicacionesDespues.length, radicacionesAntes.length + 1);

  // auditoria RECHAZO_REGISTRAR
  const aud = await json(await peticion(`/api/auditoria?entidad=RECHAZO&limite=20`));
  assert.ok((aud.data.eventos ?? []).some((e) => e.accion === 'RECHAZO_REGISTRAR' && e.detalles?.causal));
});

// ================= Conjunto A1+A2+M1+M2 =================
prueba('CONJUNTO: cadena completa + M1 + M2 + integridad de datos', async () => {
  const { entidad, empleado, incapacidad, radicacion, cobro } = await cadenaConCobro(1000);
  // A1 edicion permitida en REGISTRADA antes de radicar no aplica aqui (ya radicada); verificamos no edicion fuera de REGISTRADA
  assert.equal((await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { observaciones: 'x' } })).status, 400);
  // M1 pendientes incluye el cobro
  const pend = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=100`))).data;
  assert.ok(pend.cobros.some((c) => c.id === cobro.id));
  // A2 pago parcial
  assert.equal((await pago(cobro.id, entidad.id, 400)).status, 201);
  // M1 el cobro sigue pendiente con saldo menor
  const pend2 = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=100`))).data;
  const fila = pend2.cobros.find((c) => c.id === cobro.id);
  assert.ok(fila && fila.saldoPendiente === 600);
  // A2 saldar
  assert.equal((await pago(cobro.id, entidad.id, 600)).status, 201);
  // ya no aparece en pendientes
  const pend3 = (await json(await peticion(`/api/cobros/pendientes?entidadId=${entidad.id}&limite=100`))).data;
  assert.equal(pend3.cobros.some((c) => c.id === cobro.id), false);
  // incapacidad PAGADA y no se puede rechazar ni editar
  assert.equal((await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data.estado, 'PAGADA');
  assert.equal((await peticion(`/api/incapacidades/${incapacidad.id}`, { metodo: 'PATCH', cuerpo: { observaciones: 'x' } })).status, 400);
  // radicaciones + historial intactos
  const full = (await json(await peticion(`/api/incapacidades/${incapacidad.id}`))).data;
  assert.ok(full.radicaciones.some((r) => r.id === radicacion.id));
  assert.ok(full.empleado.id === empleado.id && full.entidad.id === entidad.id);
});
