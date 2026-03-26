import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE_BYTES } from '../../constants/file.constants';
import { FileTooLargeError, UnsupportedFormatError } from '../../errors/file.errors';
import { AllowedMimeType } from './file.types';

const allowedMimeTypes = new Set<string>(ALLOWED_MIME_TYPES);

export const validateFileType = (mimeType: string): AllowedMimeType => {
  if (!allowedMimeTypes.has(mimeType)) {
    throw new UnsupportedFormatError(mimeType);
  }

  return mimeType as AllowedMimeType;
};

export const validateFileSize = (fileSizeBytes: number): number => {
  if (fileSizeBytes > MAX_FILE_SIZE_BYTES) {
    throw new FileTooLargeError(fileSizeBytes);
  }

  return fileSizeBytes;
};
