
import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { createSQLiteRepository } from './repositories/sqlite.js';
import { PORT } from './config.js';

export function startServer(port = PORT) {
  const repository = createSQLiteRepository();
  const server = createAppServer({ repository });

  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
