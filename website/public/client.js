// Talks to the Whistle server. Every page uses this instead of calling fetch directly.
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body) {
  // The X-Whistle header is how the server knows a request came from our own pages.
  const options = { method, headers: { 'X-Whistle': '1' }, credentials: 'same-origin' };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  // A signed-out or expired session sends the person to the login page (not while they are logging in).
  if (response.status === 401 && !/^\/(login|invite)/.test(location.pathname) && !url.startsWith('/api/login')) {
    location.assign('/login');
  }
  if (!response.ok) throw new ApiError(response.status, data.error || 'Something went wrong. Try again.');
  return data;
}

const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
};
