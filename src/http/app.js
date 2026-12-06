// Build 3: the web server, built on node:http only.
// This layer turns HTTP into function calls and errors into JSON.
// It holds NO business rules: those stay in src/domain.

import http from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { DomainError } from '../domain/errors.js';
import { createRouter } from './router.js';



const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

// One place that decides which HTTP status each error code gets.
export const STATUS_BY_CODE = {
  VALIDATION: 400,
  BAD_JSON: 400,
  UNAUTHENTICATED: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  SOLD_OUT: 409,
  NOT_SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
};

// Every error the client ever sees has exactly this shape.
export function errorBody(code, message) {
  return { error: { code, message } };
}

function sendJson(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(payload);
}

function sendError(res, error, logger) {
  if (error instanceof DomainError) {
    sendJson(res, STATUS_BY_CODE[error.code] ?? 400, errorBody(error.code, error.message));
    return;
  }
  // Anything else is OUR bug. Log the details here; the client only ever sees a
  // generic message, so a stack trace can never leak.
  logger.error(error);
  sendJson(res, 500, errorBody('INTERNAL', 'Something went wrong'));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk); // keep draining, but stop storing
  }
  if (size > MAX_BODY_BYTES) {
    throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body is too large');
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function parseJson(text) {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError('BAD_JSON', 'Request body is not valid JSON');
  }
}

function isInside(root, target) {
  return target === root || target.startsWith(root + path.sep);
}

// Finds the real file for a URL path, or null. It can never return a path
// outside `root`, even through "..", encoded dots or symbolic links.
async function resolveFile(root, decodedPath) {
  let target = path.resolve(root, `.${decodedPath}`);
  if (!isInside(root, target)) return null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let real;
    try {
      real = await realpath(target);
    } catch {
      return null;
    }
    if (!isInside(root, real)) return null;
    const info = await stat(real);
    if (info.isFile()) return real;
    if (!info.isDirectory()) return null;
    target = path.join(real, 'index.html'); // a folder serves its index.html
  }
  return null;
}

async function serveStatic(req, res, publicDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new DomainError('VALIDATION', 'The URL is not correctly encoded');
  }
  if (decoded.includes('\0')) throw new DomainError('VALIDATION', 'The URL is not valid');

  let root;
  try {
    root = await realpath(publicDir);
  } catch {
    throw new DomainError('NOT_FOUND', 'File not found');
  }
  const file = await resolveFile(root, decoded);
  if (!file) throw new DomainError('NOT_FOUND', 'File not found');

  const content = await readFile(file);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': content.length,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(req.method === 'HEAD' ? undefined : content);
}

// routes(router) lets the caller add routes. Build 4 uses it for the real API.
export function createApp({ publicDir, routes, logger = console } = {}) {
  const router = createRouter();
  router.get('/health', () => ({ body: { status: 'ok' } }));
  if (routes) routes(router);

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    try {
      const rawUrl = req.url ?? '/';
      const questionMark = rawUrl.indexOf('?');
      const pathname = questionMark === -1 ? rawUrl : rawUrl.slice(0, questionMark);
      const queryString = questionMark === -1 ? '' : rawUrl.slice(questionMark + 1);
      if (!pathname.startsWith('/')) throw new DomainError('VALIDATION', 'The URL is not valid');

      const found = router.match(req.method, pathname);

      if (found.type === 'match') {
        const body = BODY_METHODS.has(req.method) ? parseJson(await readBody(req)) : undefined;
        const result = await found.handler({
          req,
          params: found.params,
          query: new URLSearchParams(queryString),
          body,
        });
        if (result === undefined || result.body === undefined) {
          res.writeHead(result?.status ?? 204);
          res.end();
          return;
        }
        sendJson(res, result.status ?? 200, result.body);
        return;
      }

      if (found.type === 'method_not_allowed') {
        sendJson(res, 405, errorBody('METHOD_NOT_ALLOWED', 'That method is not allowed here'), {
          Allow: found.allowed.join(', '),
        });
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        throw new DomainError('NOT_FOUND', 'No such API route');
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        await serveStatic(req, res, publicDir, pathname);
        return;
      }
      sendJson(res, 405, errorBody('METHOD_NOT_ALLOWED', 'That method is not allowed here'), {
        Allow: 'GET, HEAD',
      });
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendError(res, error, logger);
    }
  };
}

export function createServer(options) {
  return http.createServer(createApp(options));
}