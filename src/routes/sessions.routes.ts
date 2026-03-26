import { Router } from 'express';
import { getSessionDetails } from '../controllers/sessions.controller';
import { getSessionReport } from '../controllers/report.controller';
import { validateSession } from '../controllers/validate.controller';

const router = Router();

router.post('/:sessionId/validate', validateSession);
router.get('/:sessionId/report', getSessionReport);
router.get('/:sessionId', getSessionDetails);

export default router;
