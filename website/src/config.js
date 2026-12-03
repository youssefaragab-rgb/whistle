// Settings come from environment variables, with safe defaults for running on this Mac.
const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');
const port = Number(process.env.PORT || 3005);

module.exports = {
  port,
  // 127.0.0.1 means only this computer can reach the site. Change HOST only when moving to a real server.
  host: process.env.HOST || '127.0.0.1',
  // The database, backups and sent emails live here. This folder is never committed to git.
  dataDir: process.env.WHISTLE_DATA || path.join(projectRoot, 'data'),
  // Used to build the links inside invitation emails.
  baseUrl: (process.env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  // Turn on once the site is served over HTTPS, so login cookies are never sent in the clear.
  secureCookies: process.env.SECURE_COOKIES === '1',
  // Set when a trusted proxy (the cloud host) forwards the real visitor address.
  trustProxy: process.env.TRUST_PROXY === '1',
  // Email: "outbox" saves messages to a file; "resend" delivers them. The key is a secret and only ever lives in the environment.
  mailDriver: process.env.MAIL_DRIVER || 'outbox',
  mailFrom: process.env.MAIL_FROM || '',
  mailReplyTo: process.env.MAIL_REPLY_TO || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  // Address lookup for distances: "census" (free US Census service, no key) or "off". Home addresses are sent to the lookup service once each.
  geocoder: process.env.GEOCODER || 'census',
  // Optional. With a Google Maps Platform key (Places API) the park search finds parks by name much better. A secret: environment only.
  googleMapsKey: process.env.GOOGLE_MAPS_API_KEY || '',
  production: process.env.NODE_ENV === 'production',
  // Where the page files are. WHISTLE_PUBLIC lets a test copy of the pages be tried before it replaces the real ones.
  publicDir: path.resolve(process.env.WHISTLE_PUBLIC || path.join(__dirname, '..', 'public')),
};
