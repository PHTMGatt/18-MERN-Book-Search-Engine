import { createApp } from './app.js';

const { app } = await createApp();
const { default: db } = await import('./config/connection.js');
await db.asPromise();

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Listening on port ${port}`));
