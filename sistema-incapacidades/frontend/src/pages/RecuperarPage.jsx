import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authService } from '../services/auth.service.js';
import { mensajeError } from '../api/client.js';

export function RecuperarPage() {
  const [correo, setCorreo] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [enviado, setEnviado] = useState(false);
  const [devUrl, setDevUrl] = useState(null);

  const enviar = async (evento) => {
    evento.preventDefault();
    setCargando(true);
    setError(null);
    try {
      const respuesta = await authService.recuperar(correo.trim());
      // Mensaje genérico: no revela si el correo está registrado.
      setEnviado(true);
      // Enlace local temporal SOLO en desarrollo (el backend no lo envía en producción).
      setDevUrl(respuesta?.data?.devResetUrl ?? null);
    } catch (fallo) {
      // Errores controlados. No revela token.
      setError(mensajeError(fallo));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-panel" style={{ width: '100%', maxWidth: '460px', margin: '0 auto' }}>
        <div className="login-card">
          <h2 className="h3 fw-bold mb-1">Recuperar contraseña</h2>
          <p className="text-muted mb-4">Introduce tu correo electrónico. Si tienes una cuenta activa, podrás restablecer tu contraseña con un enlace local temporal.</p>

          {error && <div className="alert alert-danger">{error}</div>}

          {enviado ? (
            <>
            <div className="alert alert-info" role="status">
              <strong>Si el correo corresponde a una cuenta activa</strong>, puedes restablecer tu contraseña.
              <strong> No se envía ningún correo electrónico.</strong> En desarrollo local usa el enlace temporal de abajo.
              El enlace es válido 20 minutos y solo se puede usar una vez.
            </div>
            {devUrl && (
              <div className="alert alert-warning small" role="note">
                <div className="fw-semibold mb-1">Enlace local temporal (solo desarrollo; no se muestra en producción):</div>
                <a href={devUrl} className="text-break">{devUrl}</a>
                <div className="mt-2 d-flex gap-2">
                  <a href={devUrl} className="btn btn-sm btn-primary">Abrir enlace</a>
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => navigator.clipboard?.writeText(devUrl)}>Copiar</button>
                </div>
              </div>
            )}
            </>
          ) : (
            <form onSubmit={enviar}>
              <div className="mb-3">
                <label htmlFor="correoRecuperar" className="form-label fw-semibold">Correo electrónico</label>
                <input
                  id="correoRecuperar"
                  type="email"
                  className="form-control form-control-lg"
                  autoComplete="username"
                  placeholder="nombre@empresa.com"
                  value={correo}
                  onChange={(evento) => setCorreo(evento.target.value)}
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary btn-lg w-100 fw-semibold" disabled={cargando}>
                {cargando ? 'Enviando…' : 'Enviar enlace de recuperación'}
              </button>
            </form>
          )}

          <p className="text-muted small mb-0 mt-4">
            <Link to="/login">← Volver al inicio de sesión</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
