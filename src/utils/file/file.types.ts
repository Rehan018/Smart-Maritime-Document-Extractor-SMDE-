import { ALLOWED_MIME_TYPES } from '../../constants/file.constants';

export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export interface ProcessedFile {
  originalFileName: string;
  mimeType: AllowedMimeType;
  fileSizeBytes: number;
  sha256Hash: string;
  base64Content: string;
}
