import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { JobsService } from '../services/jobs/jobs.service';

const jobsService = new JobsService();

export const getJobStatus = asyncHandler(async (req: Request, res: Response) => {
  const job = await jobsService.getJobStatus(req.params.jobId);
  res.status(200).json(job);
});
