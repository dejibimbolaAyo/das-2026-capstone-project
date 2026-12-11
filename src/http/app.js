import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { EVENT_IMAGE_DIRECTORY } from '../config.js';
import { Router } from './router.js';
import { applySecurityHeaders } from './securityHeaders.js';

const DEFAULT_PUBLIC_DIRECTORY = fileURLToPath(new URL('../../public/', import.meta.url));
const MAX_JSON_BODY_BYTES = 3 * 1024 * 1024;
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
};

// The one place where an error code becomes an HTTP status.
// Any DomainError code not listed here is a 400.
const STATUS_BY_CODE = {
  VALIDATION: 400,
  INVALID_JSON: 400,
  INVALID_PATH: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  INVALID_TICKET: 400,
  ALREADY_CHECKED_IN: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
};

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function sendError(response, status, code, message, details = {}) {
  const publicDetails = code === 'ALREADY_CHECKED_IN' ? { checkedInAt: details.checkedInAt } : {};
  sendJson(response, status, { error: { code, message, ...publicDetails } });
}

async function readJsonBody(request) {
  const contentType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return undefined;

  let text = '';
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_JSON_BODY_BYTES) {
      throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body is too large');
    }
    text += chunk;
  }
  if (!text) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError('INVALID_JSON', 'Request body must contain valid JSON');
  }
}

async function servePublicFile(response, pathname, publicDirectory, method, { stripPrefix = '' } = {}) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendError(response, 400, 'INVALID_PATH', 'The request path is invalid');
    return;
  }

  const root = resolve(publicDirectory);
  // "/" is index.html, and a path with no extension is an .html page: /docs -> docs.html.
  const filePath = stripPrefix
    ? decodedPath.slice(stripPrefix.length) || '/'
    : decodedPath === '/'
      ? '/index.html'
      : extname(decodedPath)
        ? decodedPath
        : `${decodedPath}.html`;
  const requestedPath = resolve(root, `.${filePath}`);
  const relativePath = relative(root, requestedPath);
  if (isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
    sendError(response, 404, 'NOT_FOUND', 'File not found');
    return;
  }

  try {
    const [realRoot, realFile] = await Promise.all([realpath(root), realpath(requestedPath)]);
    const actualRelativePath = relative(realRoot, realFile);
    if (
      isAbsolute(actualRelativePath) ||
      actualRelativePath === '..' ||
      actualRelativePath.startsWith(`..${sep}`)
    ) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }

    const fileStats = await stat(realFile);
    if (!fileStats.isFile()) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }
    response.writeHead(200, {
      'content-length': fileStats.size,
      'content-type': CONTENT_TYPES[extname(realFile).toLowerCase()] ?? 'application/octet-stream',
    });
    if (method === 'HEAD') {
      response.end();
      return;
    }
    const stream = createReadStream(realFile);
    stream.on('error', () => {
      if (response.headersSent) response.destroy();
      else sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
    });
    stream.pipe(response);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }
    throw error;
  }
}

export function createAppServer({
  router = new Router(),
  publicDirectory = DEFAULT_PUBLIC_DIRECTORY,
  frontendDirectory,
  uploadsDirectory = EVENT_IMAGE_DIRECTORY,
} = {}) {
  if (!router.match('GET', '/health')) {
    router.get('/health', () => ({ status: 200, body: { status: 'ok' } }));
  }

  return createServer(async (request, response) => {
    applySecurityHeaders(response);
    try {
      const url = new URL(request.url, 'http://localhost');
      const route = router.match(request.method ?? 'GET', url.pathname);
      const body = await readJsonBody(request);

      if (route) {
        const query = Object.fromEntries(url.searchParams);
        const result = await route.handler({ request, params: route.params, query, body });
        sendJson(response, result?.status ?? 200, result?.body ?? result ?? null);
      } else if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        sendError(response, 404, 'NOT_FOUND', 'API route not found');
      } else if (request.method === 'GET' || request.method === 'HEAD') {
        const isUpload = url.pathname.startsWith('/uploads/events/');
        const isFrontendRoute =
          frontendDirectory &&
          (url.pathname === '/' ||
            url.pathname === '/index.html' ||
            url.pathname.startsWith('/assets/') ||
            url.pathname.startsWith('/images/') ||
            (!extname(url.pathname) && url.pathname !== '/docs'));
        if (isUpload) {
          await servePublicFile(response, url.pathname, uploadsDirectory, request.method, {
            stripPrefix: '/uploads/events',
          });
        } else if (isFrontendRoute) {
          const frontendPath = extname(url.pathname) ? url.pathname : '/';
          await servePublicFile(response, frontendPath, frontendDirectory, request.method);
        } else {
          await servePublicFile(response, url.pathname, publicDirectory, request.method);
        }
      } else {
        sendError(response, 404, 'NOT_FOUND', 'Route not found');
      }
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      if (error instanceof DomainError) {
        sendError(response, STATUS_BY_CODE[error.code] ?? 400, error.code, error.message, error.details);
        return;
      }
      sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
    }
  });
}
