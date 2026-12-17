// Small web helpers: reading requests, sending answers, serving the page files safely.
const fs = require('fs');
const path = require('path');

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  // Pages may load only their own files plus the Google fonts. Nothing else, so injected scripts cannot run.
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

const sendJson = (res, status, data, headers = {}) =>
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });

async function readJson(req, limit = 100 * 1024) {
  // A request with nothing in it (like "log out") needs no content type.
  const hasBody = req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) > 0;
  if (!hasBody) return {};
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Send JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That request is too large.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('shape');
    return data;
  } catch {
    throw new HttpError(400, 'That request could not be read.');
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.json': 'application/json; charset=utf-8',
};

// Page files are served only from the public folder. ".." tricks are rejected.
function serveFile(res, publicDir, relative) {
  const target = path.resolve(publicDir, relative);
  const inside = target === publicDir || target.startsWith(publicDir + path.sep);
  const type = TYPES[path.extname(target)];
  if (!inside || !type || path.basename(target).startsWith('.')) return false;
  let data;
  try {
    data = fs.readFileSync(target);
  } catch {
    return false;
  }
  send(res, 200, data, { 'Content-Type': type, 'Cache-Control': path.extname(target) === '.html' ? 'no-cache' : 'no-cache' });
  return true;
}

module.exports = { HttpError, send, sendJson, readJson, serveFile, SECURITY_HEADERS };
