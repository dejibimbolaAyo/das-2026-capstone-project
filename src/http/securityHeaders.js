// Build 9: headers that tell the browser to be strict with our pages.
//
// Content-Security-Policy: scripts, styles and images may only come from this
//   server. There is no 'unsafe-inline', so a script injected into a page by an
//   attacker does not run, even if some text was not escaped.
// X-Content-Type-Options: the browser must trust our Content-Type, not guess.
// Referrer-Policy: do not tell other sites which page the user came from.

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// The API docs page loads the Scalar viewer from one named CDN and needs inline
// styles. Only that page gets the looser policy.
const DOCS_CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://cdn.jsdelivr.net",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function applySecurityHeaders(response, pathname = '/') {
  response.setHeader('Content-Security-Policy', pathname === '/docs' || pathname === '/docs.html' ? DOCS_CSP : STRICT_CSP);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
}
