import { Request, Response } from 'express';
import { SessionService } from '../services/session/session.service';
import { asyncHandler } from '../utils/asyncHandler';

const sessionService = new SessionService();

export const getSessionDetails = asyncHandler(async (req: Request, res: Response) => {
  const session = await sessionService.getSessionDetails(req.params.sessionId);
  res.status(200).json(session);
});
