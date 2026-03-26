import { ALLOWED_MIME_TYPES, MAX_FILE_SIZE_BYTES } from '../constants/file.constants';

export const FILE_UPLOAD = {
  MAX_SIZE_BYTES: MAX_FILE_SIZE_BYTES,
  ACCEPTED_MIME_TYPES: ALLOWED_MIME_TYPES,
};

export const JOB_STATUS = {
  QUEUED: 'QUEUED',
  PROCESSING: 'PROCESSING',
  COMPLETE: 'COMPLETE',
  FAILED: 'FAILED',
} as const;

export const EXTRACTION_STATUS = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
} as const;

export const CONFIDENCE_LEVEL = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
} as const;
