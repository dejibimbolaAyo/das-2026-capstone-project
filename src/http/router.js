
export function createRouter() {
  const routes = [];

  function add(method, path, handler) {
    routes.push({ method: method.toUpperCase(), path, handler });
  }

  function match(method, pathname) {
    for (const route of routes) {
      if (route.method !== method.toUpperCase()) continue;

      const routeParts = route.path.split('/').filter(Boolean);
      const pathParts = pathname.split('/').filter(Boolean);

      if (routeParts.length !== pathParts.length) continue;

      const params = {};
      let matches = true;

      for (let i = 0; i < routeParts.length; i++) {
        const part = routeParts[i];

        if (part.startsWith(':')) {
          params[part.slice(1)] = decodeURIComponent(pathParts[i]);
        } else if (part !== pathParts[i]) {
          matches = false;
          break;
        }
      }

      if (matches) return { handler: route.handler, params };
    }

    return null;
  }

  return { add, match };
}
