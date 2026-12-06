// Build 5: start the server backed by SQLite with `npm start`.

import { loadConfig } from './config.js';
import { createServer } from './http/app.js';
import { createRoutes } from './compose.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const db = openDatabase(config.dbPath);
const repo = createSqliteRepository(db);
const server = createServer({ publicDir: config.publicDir, routes: createRoutes({ repo }) });

server.listen(config.port, () => {
  console.log(`Event Ticketing server running at http://localhost:${server.address().port}`);
  console.log(`Database: ${config.dbPath}`);
  console.log('Try /health. Press Ctrl+C to stop.');
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}. Closing server...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));