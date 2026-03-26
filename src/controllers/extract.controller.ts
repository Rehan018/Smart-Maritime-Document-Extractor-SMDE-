import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/apiError';
import { ExtractService } from '../services/extract';

const extractService = new ExtractService();

const resolveMode = (value: unknown): 'sync' | 'async' => {
  if (value === undefined || value === 'sync') {
    return 'sync';
  }

  if (value === 'async') {
    return 'async';
  }

  throw new ApiError(400, 'Only sync and async modes are supported.', 'UNSUPPORTED_MODE', {
    mode: value,
  });
};

const getOptionalString = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmedValue = value.trim();

  return trimmedValue === '' ? undefined : trimmedValue;
};

export const extractDocument = asyncHandler(async (req: Request, res: Response) => {
  const mode = resolveMode(req.query.mode);
  const sessionId = getOptionalString(req.body.sessionId);
  console.log('CONTROLLER SEES:', !!req.file);

  const result =
    mode === 'async'
      ? await extractService.handleAsyncExtraction({
          mode,
          sessionId,
          file: req.file,
        })
      : await extractService.handleSyncExtraction({
          mode,
          sessionId,
          file: req.file,
        });

  if (result.deduplicated) {
    res.setHeader('X-Deduplicated', 'true');
  }

  res.status(result.statusCode).json(result.response);
});
