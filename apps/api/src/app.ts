import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { openApiSpec } from './config/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { campusesRouter } from './modules/campuses/campuses.routes.js';
import { dashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { itemsRouter } from './modules/items/items.routes.js';
import { matchesRouter } from './modules/matches/matches.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { recoveryRouter } from './modules/recovery/recovery.routes.js';
import { verificationRouter } from './modules/verification/verification.routes.js';
import { healthRouter } from './routes/health.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = env.FRONTEND_URL.split(',').map((o) => o.trim()).filter(Boolean);
  if (process.env.VERCEL_URL) allowedOrigins.push(`https://${process.env.VERCEL_URL}`);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    allowedOrigins.push(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    })
  );
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please try again later.',
        },
      },
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openApiSpec));

  app.use('/api/v1', healthRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/campuses', campusesRouter);
  app.use('/api/v1/items', itemsRouter);
  app.use('/api/v1/matches', matchesRouter);
  app.use('/api/v1/verification', verificationRouter);
  app.use('/api/v1/recovery', recoveryRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/dashboard', dashboardRouter);
  app.use('/api/v1/analytics', dashboardRouter);
  app.use('/api/v1/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
