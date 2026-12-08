import { Router } from 'express';
import { env, getIntegrationStatus } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  const integrations = getIntegrationStatus();

  let aiEngineStatus: {
    reachable: boolean;
    status: string;
    details?: unknown;
  } = {
    reachable: false,
    status: 'unreachable',
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const response = await fetch(`${env.AI_SERVICE_URL}/health`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (response.ok) {
      const payload = await response.json();
      aiEngineStatus = {
        reachable: true,
        status: 'ok',
        details: payload,
      };
    } else {
      aiEngineStatus = {
        reachable: true,
        status: `http_${response.status}`,
      };
    }
  } catch {
    aiEngineStatus = {
      reachable: false,
      status: 'unavailable',
    };
  }

  res.status(200).json({
    service: 'findly-api',
    status: 'ok',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    integrations: {
      ...integrations,
      aiEngine: aiEngineStatus,
    },
  });
});
