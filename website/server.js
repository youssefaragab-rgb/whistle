// Starts the Whistle site and its database.
const path = require('path');
const config = require('./src/config');
const { open } = require('./src/db');
const { createMailer } = require('./src/mail');
const { createApp } = require('./src/app');

const db = open(path.join(config.dataDir, 'whistle.db'));
const mail = createMailer({ driver: config.mailDriver, dataDir: config.dataDir });
const app = createApp({ db, config, mail });

const server = app.listen(config.port, config.host);
server.on('listening', () => console.log(`Whistle is running at ${config.baseUrl} (database: ${path.join(config.dataDir, 'whistle.db')})`));
server.on('error', (error) => {
  console.error(`Could not start: ${error.message}`);
  process.exit(1);
});

// Tidy out expired sign-ins and old invitations every hour.
setInterval(() => app.api.sweep(), 60 * 60 * 1000).unref();

// Finish current work before stopping, so the database is closed cleanly.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
