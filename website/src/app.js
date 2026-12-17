// Puts the pieces together: the API, the protected pages, and the public files.
const http = require('http');
const auth = require('./auth');
const { createApi } = require('./api');
const { send, serveFile } = require('./http');

// Which page each address shows, and who may see it. "role: null" means anyone, signed in or not.
const PAGES = {
  '/': { file: 'index.html', role: 'assignor' },
  '/assign': { file: 'assign.html', role: 'assignor' },
  '/referees': { file: 'referees.html', role: 'assignor' },
  '/settings': { file: 'settings.html', role: 'assignor' },
  '/import': { file: 'import.html', role: 'assignor' },
  '/organizations': { file: 'organizations.html', role: 'assignor' },
  '/organizations/new': { file: 'organization-new.html', role: 'assignor' },
  '/organizations/edit': { file: 'organization-new.html', role: 'assignor' },
  '/files': { file: 'files.html', role: 'assignor' },
  '/home': { file: 'home.html', role: 'referee' },
  '/availability': { file: 'availability.html', role: 'referee' },
  '/pay': { file: 'pay.html', role: 'referee' },
  '/profile': { file: 'profile.html', role: 'referee' },
  '/login': { file: 'login.html', role: null },
  '/forgot': { file: 'forgot.html', role: null },
  '/logos': { file: 'logos.html', role: null },
};
const homeFor = (user) => (user.role === 'assignor' ? '/' : '/home');

function createApp({ db, config, mail, geocoder, now }) {
  const api = createApi({ db, config, mail, geocoder, now });

  const redirect = (res, to) => send(res, 302, '', { Location: to, 'Cache-Control': 'no-store' });
  const notFound = (res) => send(res, 404, 'Page not found', { 'Content-Type': 'text/plain; charset=utf-8' });

  async function onRequest(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return api.handle(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', { 'Content-Type': 'text/plain; charset=utf-8' });

    const user = auth.userForSession(db, auth.parseCookies(req.headers.cookie)[auth.SESSION_COOKIE], now ? now() : Date.now());
    const invite = url.pathname.match(/^\/invite\/[A-Za-z0-9_-]+$/);
    const reset = url.pathname.match(/^\/reset\/[A-Za-z0-9_-]+$/);
    const offer = url.pathname.match(/^\/offer\/[A-Za-z0-9_-]+$/);
    const page = invite ? { file: 'invite.html', role: null } : reset ? { file: 'reset.html', role: null } : offer ? { file: 'offer.html', role: null } : PAGES[url.pathname];

    if (page) {
      // Signed-out visitors go to the login page; each role is kept to its own pages.
      if (page.role && !user) return redirect(res, '/login');
      if (page.role && user.role !== page.role) return redirect(res, homeFor(user));
      if (url.pathname === '/login' && user) return redirect(res, homeFor(user));
      return serveFile(res, config.publicDir, page.file) || notFound(res);
    }
    // Everything else is a style, script or image from the public folder. Page files are not served directly.
    if (url.pathname.endsWith('.html') || !serveFile(res, config.publicDir, `.${url.pathname}`)) return notFound(res);
  }

  return { onRequest, api, listen: (port, host) => http.createServer(onRequest).listen(port, host) };
}

module.exports = { createApp, PAGES };
