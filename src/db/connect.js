import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongoServer = null;
let connectPromise = null;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {

      const externalUri = process.env.MONGODB_URI;
      if (externalUri) {
        await mongoose.connect(externalUri);
        return mongoose.connection;
      }

      mongoServer = await MongoMemoryServer.create();
      const uri = mongoServer.getUri();
      await mongoose.connect(uri);
      return mongoose.connection;
    } catch (err) {
      connectPromise = null;
      throw err;
    }
  })();

  return connectPromise;
}

export async function disconnectDB() {
  connectPromise = null;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

export function isConnected() {
  return mongoose.connection.readyState === 1;
}
