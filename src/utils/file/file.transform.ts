import { MissingFileError } from '../../errors/file.errors';
import { computeSHA256 } from './file.hash';
import { ProcessedFile } from './file.types';
import { validateFileSize, validateFileType } from './file.validator';

export const bufferToBase64 = (buffer: Buffer): string => {
  return buffer.toString('base64');
};

export const buildProcessedFile = (file?: Express.Multer.File): ProcessedFile => {
  if (!file) {
    throw new MissingFileError();
  }

  const mimeType = validateFileType(file.mimetype);
  const fileSizeBytes = validateFileSize(file.buffer.byteLength);
  const sha256Hash = computeSHA256(file.buffer);
  const base64Content = bufferToBase64(file.buffer);

  return {
    originalFileName: file.originalname,
    mimeType,
    fileSizeBytes,
    sha256Hash,
    base64Content,
  };
};
