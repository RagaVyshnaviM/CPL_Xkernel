import { createApp } from './app.ts';
import { config } from './config.ts';


createApp().listen(config.port, (error) => {
  if (error) throw error;
  console.log(`API on http://localhost:${config.port}`);
});
