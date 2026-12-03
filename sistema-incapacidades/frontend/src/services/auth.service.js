import { api } from '../api/client.js';

export const authService = {
  login: (credenciales) => api.post('/auth/login', credenciales),
  me: (opciones) => api.get('/auth/me', opciones),
  logout: () => api.post('/auth/logout'),
  recuperar: (correo) => api.post('/auth/recuperar', { correo }),
  validarTokenRecuperacion: (token) => api.get('/auth/recuperar/validar?token=' + encodeURIComponent(token)),
  confirmarRecuperacion: (token, password, passwordConfirmacion) => api.post('/auth/recuperar/confirmar', { token, password, passwordConfirmacion })
};
