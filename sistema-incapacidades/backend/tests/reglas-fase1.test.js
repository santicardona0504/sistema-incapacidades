import test from 'node:test';
import assert from 'node:assert/strict';
import { aNumero, pagoDentroDeSaldo } from '../src/utils/dinero.js';
import { normalizarPaginacion } from '../src/utils/paginacion.js';
import { validarEdicionPermitida, calcularCambios } from '../src/modules/incapacidades/incapacidad.rules.js';
import {
  validarCambioEstadoGenerico,
  validarTransicion,
  TRANSICIONES_PERMITIDAS
} from '../src/modules/incapacidades/estado.service.js';

function capturarError(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return null;
}

test('normalizarPaginacion calcula páginas y offset sin importar el volumen', () => {
  assert.deepEqual(normalizarPaginacion({ pagina: 1, limite: 20 }, 0), {
    total: 0,
    pagina: 1,
    limite: 20,
    totalPaginas: 0,
    offset: 0
  });

  assert.deepEqual(normalizarPaginacion({ pagina: 3, limite: 100 }, 250), {
    total: 250,
    pagina: 3,
    limite: 100,
    totalPaginas: 3,
    offset: 200
  });

  const exceso = normalizarPaginacion({ pagina: 2, limite: 5000 }, 10);
  assert.equal(exceso.limite, 100, 'el límite nunca supera 100');
  assert.equal(exceso.pagina, 2);

  const invalida = normalizarPaginacion({ pagina: -4, limite: 0 }, -10);
  assert.equal(invalida.pagina, 1);
  assert.equal(invalida.limite, 20);
  assert.equal(invalida.total, 0);
});

test('pagoDentroDeSaldo acepta el saldo exacto y rechaza sobrepagos', () => {
  assert.equal(pagoDentroDeSaldo(100, 100), true);
  assert.equal(pagoDentroDeSaldo(100.01, 100), false);
  assert.equal(pagoDentroDeSaldo(0, 100), false);
  assert.equal(pagoDentroDeSaldo(-1, 100), false);
  assert.equal(pagoDentroDeSaldo(0.1 + 0.2, 0.3), true, 'compara con dos decimales');
  assert.equal(aNumero(100.01) + aNumero(99.99), 200);
});

test('validarEdicionPermitida solo admite el estado REGISTRADA', () => {
  const registrada = { id: 1, estado: 'REGISTRADA', empleadoId: 10, entidadId: 20 };

  assert.doesNotThrow(() => validarEdicionPermitida(registrada, { observaciones: 'ajuste' }));
  assert.doesNotThrow(() => validarEdicionPermitida(registrada, { empleadoId: 10, entidadId: 20 }));

  for (const estado of ['TRANSCRITA', 'COBRADA', 'RECHAZADA', 'PAGADA']) {
    const error = capturarError(() =>
      validarEdicionPermitida({ ...registrada, estado }, { observaciones: 'cambio' })
    );
    assert.ok(error, `debe rechazar edición en ${estado}`);
    assert.equal(error.statusCode, 400);
    assert.match(error.message, /REGISTRADA/);
  }
});

test('validarEdicionPermitida protege empleado y entidad cuando hay radicaciones', () => {
  const registrada = { id: 1, estado: 'REGISTRADA', empleadoId: 10, entidadId: 20 };

  assert.doesNotThrow(() =>
    validarEdicionPermitida(registrada, { empleadoId: '10', entidadId: 20 }, { tieneRadicaciones: true })
  );
  assert.doesNotThrow(() =>
    validarEdicionPermitida(registrada, { fechaFin: new Date('2026-03-01') }, { tieneRadicaciones: true })
  );

  const cambiaEmpleado = capturarError(() =>
    validarEdicionPermitida(registrada, { empleadoId: 11 }, { tieneRadicaciones: true })
  );
  assert.equal(cambiaEmpleado?.statusCode, 400);
  assert.match(cambiaEmpleado.message, /empleado ni la entidad/);

  const cambiaEntidad = capturarError(() =>
    validarEdicionPermitida(registrada, { entidadId: 21 }, { tieneRadicaciones: true })
  );
  assert.equal(cambiaEntidad?.statusCode, 400);
});

test('calcularCambios audita solo los valores que realmente cambian', () => {
  const actual = {
    empleadoId: 10,
    entidadId: 20,
    tipo: 'INCAPACIDAD_TEMPORAL',
    origen: 'COMUN',
    fechaInicio: new Date('2026-02-01T00:00:00.000Z'),
    fechaFin: new Date('2026-02-05T00:00:00.000Z'),
    fechaRecepcion: new Date('2026-02-06T00:00:00.000Z'),
    observaciones: null
  };

  const cambios = calcularCambios(actual, {
    empleadoId: '10',
    tipo: 'LICENCIA_MATERNIDAD',
    fechaFin: '2026-02-10',
    observaciones: 'Corrección'
  });

  assert.deepEqual(cambios, {
    tipo: { antes: 'INCAPACIDAD_TEMPORAL', despues: 'LICENCIA_MATERNIDAD' },
    fechaFin: { antes: '2026-02-05', despues: '2026-02-10' },
    observaciones: { antes: null, despues: 'Corrección' }
  });
  assert.equal(cambios.empleadoId, undefined, 'no registra campos sin cambios');
  assert.equal(cambios.entidadId, undefined, 'no registra campos no enviados');
});

test('el endpoint genérico no puede fijar estados con flujo formal', () => {
  for (const estado of ['TRANSCRITA', 'COBRADA', 'RECHAZADA', 'PAGADA']) {
    const error = capturarError(() => validarCambioEstadoGenerico(estado));
    assert.ok(error, `debe bloquear ${estado}`);
    assert.equal(error.statusCode, 400);
    assert.equal(error.details.flujoRequerido, true);
  }

  const rechazo = capturarError(() => validarCambioEstadoGenerico('RECHAZADA'));
  assert.match(rechazo.message, /flujo formal de rechazos/);

  assert.doesNotThrow(() => validarCambioEstadoGenerico('OTRO_ESTADO_FUTURO'));
});

test('las transiciones respetan la máquina de estados y permiten re-radicar tras rechazo', () => {
  assert.deepEqual(TRANSICIONES_PERMITIDAS.RECHAZADA, ['TRANSCRITA']);
  assert.doesNotThrow(() => validarTransicion('RECHAZADA', 'TRANSCRITA'));

  assert.throws(() => validarTransicion('RECHAZADA', 'COBRADA'), /Transición no permitida/);
  assert.throws(() => validarTransicion('PAGADA', 'TRANSCRITA'), /Transición no permitida/);
  assert.doesNotThrow(() => validarTransicion('REGISTRADA', 'TRANSCRITA'));
  assert.throws(() => validarTransicion('TRANSCRITA', 'TRANSCRITA'), /ya está en el estado/);
});
