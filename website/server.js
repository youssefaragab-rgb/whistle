// Serves the Whistle site at http://localhost:3005
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3005;
const routes = {
  '/': 'index.html',
  '/home': 'home.html',
  '/availability': 'availability.html',
  '/pay': 'pay.html',
  '/app.css': 'app.css',
  '/store.js': 'store.js',
  '/ui.js': 'ui.js',
  '/games.js': 'games.js',
  '/home.js': 'home.js',
  '/availability.js': 'availability.js',
  '/pay.js': 'pay.js',
  '/brand.css': 'brand.css',
  '/logo.svg': 'logo.svg',
  '/logos': 'logos.html',
  '/logo-options/0-previous.svg': 'logo-options/0-previous.svg',
  '/logo-options/4-cards-app-icon.svg': 'logo-options/4-cards-app-icon.svg',
  '/logo-options/1-monogram.svg': 'logo-options/1-monogram.svg',
  '/logo-options/2-sound.svg': 'logo-options/2-sound.svg',
  '/logo-options/3-crest.svg': 'logo-options/3-crest.svg',
  '/logo-options/4-cards.svg': 'logo-options/4-cards.svg',
  '/logo-options/5-wordmark.svg': 'logo-options/5-wordmark.svg',
};

http
  .createServer((request, response) => {
    const file = routes[request.url.split('?')[0]];
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain' });
      response.end('Page not found');
      return;
    }
    fs.readFile(path.join(__dirname, 'public', file), (error, data) => {
      if (error) {
        response.writeHead(500, { 'Content-Type': 'text/plain' });
        response.end('Could not read the page');
        return;
      }
      const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' };
      const type = types[path.extname(file)];
      response.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
      response.end(data);
    });
  })
  // 127.0.0.1 keeps the site private to this computer.
  .listen(PORT, '127.0.0.1', () => console.log(`Whistle is running at http://localhost:${PORT}`));
