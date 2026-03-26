import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { SessionValidationService } from '../services/session/validation.service';

const sessionValidationService = new SessionValidationService();

export const validateSession = asyncHandler(async (req: Request, res: Response) => {
  const result = await sessionValidationService.validateSession(req.params.sessionId);
  res.status(200).json(result);
});
