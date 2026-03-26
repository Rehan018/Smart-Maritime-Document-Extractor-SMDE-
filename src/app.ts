import express, { Application, Request, Response, NextFunction } from 'express';
import routes from './routes';
import { errorHandler } from './middlewares/errorHandler.middleware';
import { notFoundHandler } from './middlewares/notFound.middleware';
import { requestIdMiddleware } from './middlewares/requestId.middleware';
import { env } from './config/env';
import { logger } from './config/logger';

const app: Application = express();

app.use(requestIdMiddleware);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  logger.info({ reqId: req.id, method: req.method, url: req.originalUrl }, 'Incoming request');
  next();
});

app.use(env.API_PREFIX, routes);
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
