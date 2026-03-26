import { Router } from 'express';
import { extractDocument } from '../controllers/extract.controller';
import { extractRateLimit } from '../middlewares/rateLimit.middleware';
import { uploadDocument } from '../middlewares/upload.middleware';

const router = Router();

router.post('/', extractRateLimit, uploadDocument, extractDocument);

export default router;
