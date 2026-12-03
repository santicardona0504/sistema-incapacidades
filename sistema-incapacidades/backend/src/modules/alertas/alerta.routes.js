import { z } from 'zod';
import { Router } from 'express';
import { requireAuth, requirePermission } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  listarAlertasSchema,
  idAlertaSchema,
  marcarTodasSchema
} from './alerta.validation.js';
import * as controller from './alerta.controller.js';

export const alertaRoutes = Router();

alertaRoutes.use(requireAuth);

const sinCuerpoSchema = z.object({});

alertaRoutes.get('/resumen', requirePermission('ALERTAS_VER'), validate(sinCuerpoSchema), controller.resumen);
alertaRoutes.get('/', requirePermission('ALERTAS_VER'), validate(listarAlertasSchema), controller.listar);
// Las mutaciones de alertas requieren un permiso de escritura del área de
// incapacidades. Consultar alertas no habilita generarlas ni marcarlas.
alertaRoutes.post('/generar', requirePermission('INCAPACIDADES_EDITAR'), validate(sinCuerpoSchema), controller.generar);
alertaRoutes.patch('/leidas', requirePermission('INCAPACIDADES_EDITAR'), validate(marcarTodasSchema), controller.marcarTodas);
alertaRoutes.patch('/:id/leida', requirePermission('INCAPACIDADES_EDITAR'), validate(idAlertaSchema), controller.marcar);
