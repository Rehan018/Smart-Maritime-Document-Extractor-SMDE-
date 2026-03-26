import app from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { checkDatabaseConnection, disconnectDatabase } from './config/db';
import { startJobWorker, stopJobWorker } from './services/jobs/jobs.worker';

const startServer = async () => {
  const databaseReady = await checkDatabaseConnection();
  if (!databaseReady) {
    logger.fatal('Database connection failed during startup.');
    if (env.NODE_ENV === 'production') process.exit(1);
  }

  const server = app.listen(env.PORT, () => {
    logger.info({ env: env.NODE_ENV, port: env.PORT }, 'Server listening');
    logger.info({ provider: env.LLM_PROVIDER, model: env.LLM_MODEL }, 'LLM configured');
  });
  await startJobWorker();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    stopJobWorker();
    server.close(async () => {
      logger.info('HTTP server closed');
      await disconnectDatabase();
      logger.info('Database connection closed');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

startServer().catch((error) => {
  logger.fatal({ err: error }, 'Server failed to start');
  process.exit(1);
});
