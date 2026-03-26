export const WORKER_CONFIG = {
  pollIntervalMs: 1000,
  heartbeatIntervalMs: 5000,
  staleJobThresholdMs: 2 * 60 * 1000,
  maxAttempts: 2,
} as const;
