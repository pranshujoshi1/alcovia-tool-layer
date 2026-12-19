import express from 'express';
import { AppError, invalidRequestError, notFoundError, toErrorResponse } from './core/errors.js';
import { resetDatabase } from './db/seed.js';
import { getPublicToolDefinitions, TOOL_REGISTRY } from './tools/index.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const toolMap = new Map(TOOL_REGISTRY.map((t) => [t.name, t]));

  app.get('/tools', (_req, res) => {
    res.status(200).json({
      ok: true,
      data: {
        tools: getPublicToolDefinitions(),
      },
    });
  });

  app.all('/tools', (_req, _res, next) => {
    next(new AppError('invalid_request', 'Method not allowed. Use GET /tools.', 405));
  });

  app.post('/reset', async (_req, res, next) => {
    try {
      const result = await resetDatabase();
      res.status(200).json({
        ok: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  });

  app.all('/reset', (_req, _res, next) => {
    next(new AppError('invalid_request', 'Method not allowed. Use POST /reset.', 405));
  });

  for (const tool of TOOL_REGISTRY) {
    app.post(`/tools/${tool.name}`, async (req, res, next) => {
      try {
        const data = await tool.handler(req.body);
        res.status(200).json({
          ok: true,
          data,
        });
      } catch (err) {
        next(err);
      }
    });
  }

  app.all('/tools/:toolName', (req, _res, next) => {
    if (toolMap.has(req.params.toolName)) {
      return next(
        new AppError(
          'invalid_request',
          `Method ${req.method} not allowed for tool endpoint. Use POST.`,
          405
        )
      );
    }
    return next(notFoundError(`Unknown tool endpoint: ${req.params.toolName}`));
  });

  app.use((_req, _res, next) => {
    next(notFoundError('Endpoint not found.'));
  });

  // Centralized error handler — never leaks stack traces, DB internals, or file paths
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      const formatted = toErrorResponse(
        new AppError('invalid_request', 'Request body exceeds maximum allowed size.', 413)
      );
      return res.status(formatted.statusCode).json(formatted.body);
    }

    if (err instanceof SyntaxError && (err.status === 400 || 'body' in err)) {
      const formatted = toErrorResponse(invalidRequestError('Malformed JSON request body.'));
      return res.status(formatted.statusCode).json(formatted.body);
    }

    const formatted = toErrorResponse(err);
    return res.status(formatted.statusCode).json(formatted.body);
  });

  return app;
}

const app = createApp();
export default app;
