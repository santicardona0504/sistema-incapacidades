import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { authService } from '../services/auth.service.js';
import { mensajeError } from '../api/client.js';

// Misma política que el backend: mín. 8, mayúscula, minúscula, número, carácter especial.
function validarPolitica(password) {
  const errores = [];
  if (password.length < 8) errores.push('mínimo 8 caracteres');
  if (!/[A-Z]/.test(password)) errores.push('una mayúscula');
  if (!/[a-z]/.test(password)) errores.push('una minúscula');
  if (!/\d/.test(password)) errores.push('un número');
  if (!/[^A-Za-z0-9]/.test(password)) errores.push('un carácter especial');
  return errores;
}

export function RestablecerPage() {
  const [params] = useSearchParams();
  const token = useMemo(() => params.get('token') ?? '', [params]);

  const [tokenValido, setTokenValido] = useState(null); // null=cargando, true, false
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    let activo = true;
    if (!token) { setTokenValido(false); return; }
    authService.validarTokenRecuperacion(token)
      .then(() => { if (activo) setTokenValido(true); })
      .catch(() => { if (activo) setTokenValido(false); });
    return () => { activo = false; };
  }, [token]);

  const erroresPolitica = useMemo(() => validarPolitica(password), [password]);
  const coinciden = confirmacion.length === 0 || password === confirmacion;

  const enviar = async (evento) => {
    evento.preventDefault();
    setError(null);

    if (erroresPolitica.length > 0) {
      setError(`La contraseña debe incluir: ${erroresPolitica.join(', ')}.`);
      return;
    }
    if (password !== confirmacion) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setCargando(true);
    try {
      await authService.confirmarRecuperacion(token, password, confirmacion);
      setListo(true);
    } catch (fallo) {
      setError(mensajeError(fallo));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-panel" style={{ width: '100%', maxWidth: '460px', margin: '0 auto' }}>
        <div className="login-card">
          <h2 className="h3 fw-bold mb-1">Restablecer contraseña</h2>
          <p className="text-muted mb-4">Define y confirma tu contraseña nueva.</p>

          {tokenValido === null && <div className="text-muted small">Verificando enlace…</div>}

          {tokenValido === false && (
            <div className="alert alert-danger" role="alert">
              <strong>Enlace no válido.</strong> El token es incorrecto, está vencido, ya se usó o fue invalidado.
              Solicita una nueva recuperación.
              <div className="mt-2"><Link to="/recuperar">Solicitar nuevo enlace</Link></div>
            </div>
          )}

          {listo ? (
            <div className="alert alert-success" role="status">
              <strong>Contraseña actualizada.</strong> Tus sesiones anteriores quedaron invalidadas.
              <div className="mt-2"><Link className="btn btn-primary btn-sm" to="/login">Iniciar sesión</Link></div>
            </div>
          ) : tokenValido === true ? (
            <>
              {error && <div className="alert alert-danger">{error}</div>}
              <form onSubmit={enviar}>
                <div className="mb-3">
                  <label htmlFor="passwordNueva" className="form-label fw-semibold">Contraseña nueva</label>
                  <input
                    id="passwordNueva"
                    type="password"
                    className="form-control form-control-lg"
                    autoComplete="new-password"
                    value={password}
                    onChange={(evento) => setPassword(evento.target.value)}
                    required
                  />
                  <div className="form-text">Mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial.</div>
                </div>
                <div className="mb-4">
                  <label htmlFor="passwordConfirmacion" className="form-label fw-semibold">Confirmar contraseña</label>
                  <input
                    id="passwordConfirmacion"
                    type="password"
                    className="form-control form-control-lg"
                    autoComplete="new-password"
                    value={confirmacion}
                    onChange={(evento) => setConfirmacion(evento.target.value)}
                    required
                  />
                  {!coinciden && <div className="form-text text-danger">Las contraseñas no coinciden.</div>}
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-lg w-100 fw-semibold"
                  disabled={cargando || erroresPolitica.length > 0 || !coinciden || confirmacion.length === 0}
                >
                  {cargando ? 'Guardando…' : 'Guardar contraseña'}
                </button>
              </form>
            </>
          ) : null}

          <p className="text-muted small mb-0 mt-4"><Link to="/login">← Volver al inicio de sesión</Link></p>
        </div>
      </section>
    </div>
  );
}
