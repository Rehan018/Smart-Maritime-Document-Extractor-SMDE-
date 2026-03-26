import { documentRepository } from './document.repository';
import { extractionRepository } from './extraction.repository';
import { jobRepository } from './job.repository';
import { sessionRepository } from './session.repository';
import { validationRepository } from './validation.repository';

export { documentRepository } from './document.repository';
export { extractionRepository } from './extraction.repository';
export { jobRepository } from './job.repository';
export { sessionRepository } from './session.repository';
export { validationRepository } from './validation.repository';

export const repositories = {
  documentRepository,
  extractionRepository,
  jobRepository,
  sessionRepository,
  validationRepository,
} as const;

export type Repositories = typeof repositories;
