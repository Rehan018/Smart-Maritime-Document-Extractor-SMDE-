import { WORKER_CONFIG } from '../../config/worker.config';
import { logger } from '../../config/logger';
import { processNextQueuedJob, recoverStaleJobs } from './jobs.processor';

let workerLoopPromise: Promise<void> | null = null;
let stopRequested = false;

const wait = (timeMs: number) => {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, timeMs);
  });
};

const runWorkerLoop = async () => {
  try {
    const recoveredJobs = await recoverStaleJobs();

    if (recoveredJobs.requeued > 0 || recoveredJobs.failed > 0) {
      logger.warn(recoveredJobs, 'Recovered stale jobs on worker startup');
    }
  } catch (error) {
    logger.error({ err: error }, 'Failed to recover stale jobs on worker startup');
  }

  while (!stopRequested) {
    try {
      const processedJob = await processNextQueuedJob();

      if (!processedJob) {
        await wait(WORKER_CONFIG.pollIntervalMs);
      }
    } catch (error) {
      logger.error({ err: error }, 'Worker loop failed');
      await wait(WORKER_CONFIG.pollIntervalMs);
    }
  }
};

export const startJobWorker = async () => {
  if (workerLoopPromise) {
    return;
  }

  stopRequested = false;
  workerLoopPromise = runWorkerLoop().finally(() => {
    workerLoopPromise = null;
  });
};

export const stopJobWorker = () => {
  stopRequested = true;
};
