import { createApp } from './app.ts';
import { readConfig } from './config.ts';

const config = readConfig();
const app = await createApp(config);
await app.listen(config.PORT);
