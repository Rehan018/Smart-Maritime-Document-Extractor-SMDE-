import multer from 'multer';
import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/apiError';
import { FileTooLargeError } from '../errors/file.errors';
import { MAX_FILE_SIZE_BYTES } from '../constants/file.constants';
import { validateFileType } from '../utils/file';

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
  },
  fileFilter: (_req, file, callback) => {
    try {
      validateFileType(file.mimetype);
      callback(null, true);
    } catch (error) {
      callback(error as Error);
    }
  },
});

const singleDocumentUpload = uploader.single('document');

export const uploadDocument = (req: Request, res: Response, next: NextFunction) => {
  console.log('UPLOAD MIDDLEWARE REACHED:', { isJson: req.is('application/json'), hasBody: !!req.body, keys: Object.keys(req.body || {}) });
  if (req.is('application/json') && req.body && req.body.document) {
    try {
      const { document, fileName, mimeType } = req.body;
      const buffer = Buffer.from(document, 'base64');
      validateFileType(mimeType);

      if (buffer.length > MAX_FILE_SIZE_BYTES) {
        throw new FileTooLargeError(buffer.length);
      }

      Object.assign(req, { file: {
        fieldname: 'document',
        originalname: fileName || 'upload.bin',
        encoding: '7bit',
        mimetype: mimeType,
        buffer,
        size: buffer.length,
      }});
      console.log('MIDDLEWARE FILE SET:', !!req.file);
      
      return next();
    } catch (error) {
      console.error('JSON UPLOAD ERROR:', error);
      if (error instanceof Error) {
        return next(error);
      }
      return next(new ApiError(400, 'Invalid JSON upload payload.'));
    }
  }

  singleDocumentUpload(req, res, (error?: unknown) => {
    if (!error) {
      next();
      return;
    }

    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      next(new FileTooLargeError());
      return;
    }

    if (error instanceof multer.MulterError) {
      next(new ApiError(400, 'Invalid multipart upload payload.', 'INVALID_UPLOAD'));
      return;
    }

    next(error);
  });
};
