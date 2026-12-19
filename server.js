import app from './src/app.js';
import { connectDB, disconnectDB } from './src/db/connect.js';
import { seedDatabase } from './src/db/seed.js';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  await connectDB();
  await seedDatabase();

  const server = app.listen(PORT, () => {
    console.log(`Alcovia tool layer server listening on port ${PORT}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

startServer().catch(async (err) => {
  console.error('Failed to start server:', err.message);
  await disconnectDB();
  process.exit(1);
});
