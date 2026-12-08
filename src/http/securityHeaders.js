// Headers that tell the browser to be strict. They are set on every response.

// No inline scripts or styles, nothing from other sites, and the page cannot
// be shown inside another site's frame.
const STRICT_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// The API docs page (Scalar) has an inline script and loads its code and fonts
// from other sites, so it gets a looser policy than everything else.
const DOCS_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: https:",
  "font-src 'self' data: https:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const DOCS_PATHS = new Set(['/docs', '/docs.html']);

export function applySecurityHeaders(response, pathname = '') {
  response.setHeader('content-security-policy', DOCS_PATHS.has(pathname) ? DOCS_POLICY : STRICT_POLICY);
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
}
