import { Router } from 'express';
import extractRoutes from './extract.routes';
import healthRoutes from './health.routes';
import jobsRoutes from './jobs.routes';
import sessionsRoutes from './sessions.routes';

const router = Router();

router.use('/extract', extractRoutes);
router.use('/health', healthRoutes);
router.use('/jobs', jobsRoutes);
router.use('/sessions', sessionsRoutes);

export default router;
