
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { Router } from './router.js';

const DEFAULT_PUBLIC_DIRECTORY = fileURLToPath(new URL('../../public/', import.meta.url));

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
  EVENT_STARTED: 409,
  BOOKING_EXPIRED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
};

// Sends a JSON response with the supplied HTTP status.
function sendJson(response, status, body) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(body));
}

// Sends errors using one consistent JSON response format.
function sendError(response, status, code, message) {
  sendJson(response, status, {
    error: { code, message },
  });
}

// Reads and parses JSON request bodies.
// Invalid JSON is converted into a DomainError.
async function readJsonBody(request) {
  const contentType = request.headers['content-type']
    ?.split(';', 1)[0]
    .trim()
    .toLowerCase();

  if (contentType !== 'application/json') return undefined;

  let text = '';

  for await (const chunk of request) {
    text += chunk;
  }

  if (!text) return undefined;

  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError(
      'INVALID_JSON',
      'Request body must contain valid JSON',
    );
  }
}

// Serves static files from the configured public directory.
//
// When spaFallback is enabled, unknown extensionless frontend routes
// are served by React's index.html.
//
// Example:
// /events/evt-lagos-tech -> index.html
//
// Missing assets such as /assets/missing.js still return 404.
async function servePublicFile(
  response,
  pathname,
  publicDirectory,
  method,
  spaFallback = false,
) {
  let decodedPath;

  // Decode the requested URL path safely.
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    sendError(response, 400, 'INVALID_PATH', 'The request path is invalid');
    return;
  }

  const root = resolve(publicDirectory);

  // "/" maps to index.html.
  // Extensionless paths map to .html files.
  // For example, /docs maps to docs.html.
  const filePath =
    decodedPath === '/'
      ? '/index.html'
      : extname(decodedPath)
        ? decodedPath
        : `${decodedPath}.html`;

  const requestedPath = resolve(root, `.${filePath}`);
  const relativePath = relative(root, requestedPath);

  // Prevent requests from escaping the configured public directory.
  if (
    isAbsolute(relativePath) ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`)
  ) {
    sendError(response, 404, 'NOT_FOUND', 'File not found');
    return;
  }

  try {
    // Resolve both paths to their real filesystem locations.
    // This also helps protect against symbolic-link path traversal.
    const [realRoot, realFile] = await Promise.all([
      realpath(root),
      realpath(requestedPath),
    ]);

    const actualRelativePath = relative(realRoot, realFile);

    // Verify that the resolved file remains inside the public directory.
    if (
      isAbsolute(actualRelativePath) ||
      actualRelativePath === '..' ||
      actualRelativePath.startsWith(`..${sep}`)
    ) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }

    const fileStats = await stat(realFile);

    // Only serve actual files, not directories.
    if (!fileStats.isFile()) {
      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }

    // Set the response headers using the file's extension.
    response.writeHead(200, {
      'content-length': fileStats.size,
      'content-type':
        CONTENT_TYPES[extname(realFile).toLowerCase()] ??
        'application/octet-stream',
    });

    // HEAD requests return headers without sending file contents.
    if (method === 'HEAD') {
      response.end();
      return;
    }

    // Stream the requested file to the browser.
    const stream = createReadStream(realFile);

    stream.on('error', () => {
      if (response.headersSent) {
        response.destroy();
      } else {
        sendError(
          response,
          500,
          'INTERNAL_ERROR',
          'An unexpected error occurred',
        );
      }
    });

    stream.pipe(response);
  } catch (error) {
    // Handle missing files and invalid directory paths.
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      // In React SPA mode, unknown extensionless routes should load
      // the React entry point so React Router can handle the URL.
      //
      // Do not apply this fallback to missing CSS, JavaScript,
      // images, or other files that have extensions.
      if (spaFallback && decodedPath !== '/' && !extname(decodedPath)) {
        await servePublicFile(
          response,
          '/',
          publicDirectory,
          method,
        );
        return;
      }

      sendError(response, 404, 'NOT_FOUND', 'File not found');
      return;
    }

    // Let the main HTTP handler deal with unexpected errors.
    throw error;
  }
}

// Creates the HTTP server.
//
// spaFallback is disabled by default to preserve the existing
// static HTML application and its tests.
export function createAppServer({
  router = new Router(),
  publicDirectory = DEFAULT_PUBLIC_DIRECTORY,
  spaFallback = false,
} = {}) {
  // Register the health endpoint if it has not already been registered.
  if (!router.match('GET', '/health')) {
    router.get('/health', () => ({
      status: 200,
      body: { status: 'ok' },
    }));
  }

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');

      // Check registered API routes first.
      const route = router.match(
        request.method ?? 'GET',
        url.pathname,
      );

      const body = await readJsonBody(request);

      if (route) {
        const query = Object.fromEntries(url.searchParams);

        const result = await route.handler({
          request,
          params: route.params,
          query,
          body,
        });

        sendJson(
          response,
          result?.status ?? 200,
          result?.body ?? result ?? null,
        );
      } else if (
        url.pathname === '/api' ||
        url.pathname.startsWith('/api/')
      ) {
        // Unknown API endpoints must return JSON 404 responses.
        sendError(
          response,
          404,
          'NOT_FOUND',
          'API route not found',
        );
      } else if (
        request.method === 'GET' ||
        request.method === 'HEAD'
      ) {
        // Serve static files or use the React SPA fallback,
        // depending on the server configuration.
        await servePublicFile(
          response,
          url.pathname,
          publicDirectory,
          request.method,
          spaFallback,
        );
      } else {
        sendError(
          response,
          404,
          'NOT_FOUND',
          'Route not found',
        );
      }
    } catch (error) {
      // If headers have already been sent, terminate the response.
      if (response.headersSent) {
        response.destroy(error);
        return;
      }

      // Convert known application errors into HTTP responses.
      if (error instanceof DomainError) {
        sendError(
          response,
          STATUS_BY_CODE[error.code] ?? 400,
          error.code,
          error.message,
        );
        return;
      }

      // Do not expose internal errors or stack traces to clients.
      sendError(
        response,
        500,
        'INTERNAL_ERROR',
        'An unexpected error occurred',
      );
    }
  });
}
