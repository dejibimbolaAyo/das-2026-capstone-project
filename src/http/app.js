
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouter } from './router.js';

const defaultPublicDir = fileURLToPath(
  new URL('../../public/', import.meta.url)
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];

  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks).toString('utf8');
  if (!body.trim()) return null;

  return JSON.parse(body);
}

async function serveStatic(req, res, publicDir, pathname) {
  let decodedPath;

  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 400, {
      error: { code: 'BAD_REQUEST', message: 'Invalid URL path' },
    });
    return;
  }

  const requestedPath = decodedPath === '/' ? '/index.html' : decodedPath;
  const root = path.resolve(publicDir);
  const filePath = path.resolve(root, `.${requestedPath}`);
  const relativePath = path.relative(root, filePath);

  if (
    relativePath.startsWith('..') ||
    path.isAbsolute(relativePath)
  ) {
    sendJson(res, 403, {
      error: { code: 'FORBIDDEN', message: 'Path is not allowed' },
    });
    return;
  }

  try {
    const info = await stat(filePath);

    if (!info.isFile()) {
      sendJson(res, 404, {
        error: { code: 'NOT_FOUND', message: 'File not found' },
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type':
        MIME_TYPES[path.extname(filePath).toLowerCase()] ??
        'application/octet-stream',
    });

    if (req.method === 'HEAD') {
      res.end();
    } else {
      createReadStream(filePath).pipe(res);
    }
  } catch {
    sendJson(res, 404, {
      error: { code: 'NOT_FOUND', message: 'File not found' },
    });
  }
}

export function createApp(options = {}) {
  const publicDir = options.publicDir ?? defaultPublicDir;
  const router = createRouter();

  router.add('GET', '/health', () => ({
    status: 'ok',
  }));

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, { status: 'ok' });
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const contentType = req.headers['content-type'] ?? '';

        if (contentType.includes('application/json')) {
          try {
            req.body = await readJsonBody(req);
          } catch {
            sendJson(res, 400, {
              error: {
                code: 'BAD_JSON',
                message: 'Request body contains invalid JSON',
              },
            });
            return;
          }
        }
      }

      const matched = router.match(req.method, pathname);

      if (matched) {
        const result = await matched.handler({
          req,
          params: matched.params,
          query: Object.fromEntries(url.searchParams),
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, {
          error: { code: 'NOT_FOUND', message: 'API route not found' },
        });
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        await serveStatic(req, res, publicDir, pathname);
        return;
      }

      sendJson(res, 404, {
        error: { code: 'NOT_FOUND', message: 'Route not found' },
      });
    } catch {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'An unexpected error occurred',
          },
        });
      } else {
        res.destroy();
      }
    }
  });
}
