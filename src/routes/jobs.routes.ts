import { Router } from 'express';
import { getJobStatus } from '../controllers/jobs.controller';

const router = Router();

router.get('/:jobId', getJobStatus);

export default router;
