import 'dotenv/config';
import express from 'express';
import zlib from 'node:zlib';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/server/routes';
import { getDatabase, initializeDatabase } from './src/server/db';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Body parser
  app.use(express.json({ limit: '10mb' }));

  // Lightweight zero-dependency gzip compression for API JSON responses > 1 KB
  app.use('/api', (req, res, next) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!acceptEncoding.includes('gzip')) return next();

    const originalJson = res.json.bind(res);
    res.json = (body: any) => {
      const payload = JSON.stringify(body);
      if (payload.length < 1024 || res.headersSent) {
        return originalJson(body);
      }
      zlib.gzip(Buffer.from(payload, 'utf8'), (err, compressed) => {
        if (err || res.headersSent) {
          return res.type('application/json').send(payload);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(compressed.length));
        res.end(compressed);
      });
      return res;
    };
    next();
  });

  // Initialize SQLite Database with clean consolidated Schema and Bootstrap TPO Seed
  const db = getDatabase();
  await initializeDatabase(db);
  console.log('[IRON Backend] Database initialized successfully.');

  // Mount API Router
  app.use('/api', apiRouter);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Setup Vite development server middleware
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
    app.get('*', (_req, res) => {
      res.sendFile('index.html', { root: 'dist' });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[IRON Backend] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[IRON Backend] Fatal error during server startup:', err);
  process.exit(1);
});
