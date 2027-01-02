import { createServer } from 'node:http';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { attachRealtime } from './realtime/io.ts';


const server = createServer(createApp());
attachRealtime(server);
server.listen(config.port, () => console.log(`API on http://localhost:${config.port}`));
