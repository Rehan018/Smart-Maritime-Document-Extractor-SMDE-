import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ReportService } from '../services/report/report.service';

const reportService = new ReportService();

export const getSessionReport = asyncHandler(async (req: Request, res: Response) => {
  const result = await reportService.getSessionReport(req.params.sessionId);
  res.status(200).json(result);
});
