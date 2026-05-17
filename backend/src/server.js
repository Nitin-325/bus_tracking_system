const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const http = require('http');
const { connectDB } = require('./config/database');
const logger = require('./utils/logger');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();

    const app = require('./app');
    const server = http.createServer(app);

    const { initSocket } = require('./socket/socketManager');
    initSocket(server);

    server.listen(PORT, () => {
      logger.info(`🚌 Bus Tracking Server running on http://localhost:${PORT}`);
      logger.info(`📡 Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`🔍 Health check: http://localhost:${PORT}/health`);
    });

    const shutdown = (signal) => {
      logger.info(`${signal} — shutting down...`);
      server.close(() => process.exit(0));
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT',  () => shutdown('SIGINT'));

  } catch (err) {
    // connectDB already printed a human-friendly message above
    process.exit(1);
  }
};

startServer();
