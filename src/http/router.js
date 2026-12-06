// Build 3: a tiny router. Method + path, with :params.
// Rules: the first route registered wins; a trailing slash is ignored;
// :params are URL-decoded. HEAD is answered by the matching GET route.

function splitPath(path) {
  return path.split('/').filter((segment) => segment !== '');
}

export function createRouter() {
  const routes = [];

  function add(method, pattern, handler) {
    if (typeof pattern !== 'string' || !pattern.startsWith('/')) {
      throw new TypeError('A route pattern must start with "/"');
    }
    if (typeof handler !== 'function') throw new TypeError('A route needs a handler function');
    const segments = splitPath(pattern);
    for (const segment of segments) {
      if (segment.startsWith(':') && segment.length === 1) {
        throw new TypeError('A route parameter needs a name, like ":id"');
      }
    }
    routes.push({ method: method.toUpperCase(), pattern, segments, handler });
  }

  // Returns the params object if the path fits the route, otherwise null.
  function fit(route, actual) {
    if (route.segments.length !== actual.length) return null;
    const params = {};
    for (let i = 0; i < actual.length; i += 1) {
      const wanted = route.segments[i];
      if (wanted.startsWith(':')) {
        try {
          params[wanted.slice(1)] = decodeURIComponent(actual[i]);
        } catch {
          return null; // broken %-encoding never matches
        }
      } else if (wanted !== actual[i]) {
        return null;
      }
    }
    return params;
  }

  // -> { type: 'match', handler, params, pattern }
  //  | { type: 'method_not_allowed', allowed: [...] }
  //  | { type: 'none' }
  function match(method, pathname) {
    const wanted = method.toUpperCase();
    const actual = splitPath(pathname);
    const allowed = new Set();
    for (const route of routes) {
      const params = fit(route, actual);
      if (!params) continue;
      allowed.add(route.method);
      if (route.method === 'GET') allowed.add('HEAD');
      if (route.method === wanted || (wanted === 'HEAD' && route.method === 'GET')) {
        return { type: 'match', handler: route.handler, params, pattern: route.pattern };
      }
    }
    if (allowed.size > 0) return { type: 'method_not_allowed', allowed: [...allowed].sort() };
    return { type: 'none' };
  }

  const router = { add, match };
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (pattern, handler) => add(method, pattern, handler);
  }
  return router;
}