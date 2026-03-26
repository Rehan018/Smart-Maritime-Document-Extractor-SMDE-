import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { HealthService } from '../services/health/health.service';

const healthService = new HealthService();

export const checkHealth = asyncHandler(async (req: Request, res: Response) => {
  const status = await healthService.getHealthStatus();
  res.status(200).json(status);
});
