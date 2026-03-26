import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE_BYTES } from '../constants/file.constants';
import { ApiError } from './api.error';

export class MissingFileError extends ApiError {
  constructor() {
    super(400, 'No file was uploaded.', 'MISSING_FILE');
  }
}

export class UnsupportedFormatError extends ApiError {
  constructor(mimeType: string) {
    super(400, `Unsupported file format: ${mimeType}.`, 'UNSUPPORTED_FORMAT', {
      mimeType,
      allowedMimeTypes: ALLOWED_MIME_TYPES,
    });
  }
}

export class FileTooLargeError extends ApiError {
  constructor(fileSizeBytes?: number) {
    super(413, 'File exceeds the 10MB size limit.', 'FILE_TOO_LARGE', {
      maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
      ...(fileSizeBytes !== undefined ? { fileSizeBytes } : {}),
    });
  }
}
