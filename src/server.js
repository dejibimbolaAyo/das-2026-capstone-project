// Build 3: start the server with `npm start`.

import { loadConfig } from './config.js';
import { createRoutes } from './compose.js';
import { createServer } from './http/app.js';

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const server = createServer({ publicDir: config.publicDir, routes: createRoutes() });

server.listen(config.port, () => {
  console.log(`Event Ticketing server running at http://localhost:${server.address().port}`);
  console.log('Try /health. Press Ctrl+C to stop.');
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);