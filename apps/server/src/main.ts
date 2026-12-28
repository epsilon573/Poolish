import { createServer } from './server';

// Not PORT: the web server runs alongside in development, and tools set that for it.
const port = Number(process.env.GAME_PORT ?? 2567);
await createServer().listen(port);
console.log(`Game server listening on port ${port}`);
