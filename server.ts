import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { apiRouter } from './server/routes/api.ts';
import { closeDuckDB } from './server/db.ts';
import { getStorageMode } from './server/config/storage.ts';

const PORT = Number(process.env.PORT) || 3000;

function getPublicRuntimeConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabasePublishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  return {
    supabaseUrl,
    supabasePublishableKey,
  };
}

function logStructured(level: 'info' | 'warn' | 'error', event: string, meta: Record<string, unknown> = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'mandipulse',
    event,
    ...meta,
  };
  if (level === 'error') {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  // Structured request logging for API calls
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path === '/runtime-config.js') return;
      logStructured(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  // Public runtime environment config (supports Cloud Run runtime env injection without secrets)
  app.get('/api/runtime-config.js', (_req: Request, res: Response) => {
    const cfg = getPublicRuntimeConfig();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`window.__MANDIPULSE_CONFIG__ = ${JSON.stringify(cfg)};`);
  });

  app.get('/api/public-config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicRuntimeConfig());
  });

  // Mount MandiPulse Analytics & ML API
  app.use('/api', apiRouter);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir, { maxAge: '1d', index: false }));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build.');
      }
    });
  }

  // Global error handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logStructured('error', 'unhandled_error', {
      path: req.originalUrl.split('?')[0],
      message: err.message,
    });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    logStructured('info', 'server_started', {
      port: PORT,
      env: process.env.NODE_ENV || 'development',
      storageMode: getStorageMode(),
    });
  });

  // Cloud Run tuned HTTP timeouts (avoid premature 502s behind Cloud Run Envoy proxy)
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('info', 'shutdown_initiated', { signal });
    server.close(async () => {
      await closeDuckDB();
      logStructured('info', 'shutdown_complete', { signal });
      process.exit(0);
    });
    setTimeout(async () => {
      await closeDuckDB();
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startServer().catch((err) => {
  logStructured('error', 'startup_failed', { message: (err as Error).message });
  process.exit(1);
});
