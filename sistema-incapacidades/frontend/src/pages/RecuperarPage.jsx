import { useState } from 'react';
import { Link } from 'react-router-dom';
import { authService } from '../services/auth.service.js';
import { mensajeError } from '../api/client.js';

export function RecuperarPage() {
  const [correo, setCorreo] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(null);
  const [enviado, setEnviado] = useState(false);

  const enviar = async (evento) => {
    evento.preventDefault();
    setCargando(true);
    setError(null);
    try {
      await authService.recuperar(correo.trim());
      // Mensaje genérico: no revela si el correo está registrado.
      setEnviado(true);
    } catch (fallo) {
      // Errores controlados (p. ej. servicio de correo no configurado). No revela token.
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
          <p className="text-muted mb-4">Introduce tu correo electrónico. Si tienes una cuenta activa, recibirás un enlace para restablecer tu contraseña.</p>

          {error && <div className="alert alert-danger">{error}</div>}

          {enviado ? (
            <div className="alert alert-info" role="status">
              <strong>Revisa tu correo.</strong> Si el correo corresponde a una cuenta activa, recibirás instrucciones
              para restablecer tu contraseña. El enlace es válido por un tiempo limitado y solo se puede usar una vez.
            </div>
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
