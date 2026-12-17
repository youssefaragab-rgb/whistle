// Starts the Whistle site and its database.
const path = require('path');
const config = require('./src/config');
const { open } = require('./src/db');
const { createMailer } = require('./src/mail');
const { createApp } = require('./src/app');
const { createGeocoder } = require('./src/geocode');

const db = open(path.join(config.dataDir, 'whistle.db'));
require('./src/files').ensureDefaultFiles(db); // leagues that existed before the Files page get the starter files
function chooseMailer() {
  try {
    return createMailer({ driver: config.mailDriver, dataDir: config.dataDir, apiKey: config.resendApiKey, from: config.mailFrom, replyTo: config.mailReplyTo });
  } catch (error) {
    // A mistake in the email settings must not take the whole site down. Fall back to the outbox and say so loudly.
    console.error(`[mail] ${error.message} Falling back to the outbox: NO EMAIL WILL BE DELIVERED.`);
    return createMailer({ driver: 'outbox', dataDir: config.dataDir });
  }
}
const mail = chooseMailer();
console.log(`[mail] driver: ${mail.driver}${mail.delivers ? ' (delivering real email)' : ' (messages are saved to a file, not delivered)'}`);
const geocoder = createGeocoder(config.geocoder, { googleKey: config.googleMapsKey });
console.log(`[geocode] driver: ${geocoder.driver}, park search: ${geocoder.placeSearch}`);
const app = createApp({ db, config, mail, geocoder });

const server = app.listen(config.port, config.host);
server.on('listening', () => console.log(`Whistle is running at ${config.baseUrl} (database: ${path.join(config.dataDir, 'whistle.db')})`));
server.on('error', (error) => {
  console.error(`Could not start: ${error.message}`);
  process.exit(1);
});

// Tidy out expired sign-ins and old invitations every hour.
setInterval(() => app.api.sweep(), 60 * 60 * 1000).unref();
// Also every hour: try again for any address that could not be found on the map.
setInterval(() => app.api.findMissingParks().catch((error) => console.error(`[geocode] automatic park search failed: ${error.message}`)), 60 * 60 * 1000).unref();
setInterval(() => app.api.retryLocations().catch((error) => console.error(`[geocode] retry failed: ${error.message}`)), 60 * 60 * 1000).unref();

// Finish current work before stopping, so the database is closed cleanly.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
