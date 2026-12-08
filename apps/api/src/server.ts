import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`Findly AI API running on http://localhost:${env.PORT}/api/v1`);
});
