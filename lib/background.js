// Work that continues after the HTTP response (tracking runs, AI scoring).
// Locally the Node server just keeps running. On Vercel a function can be frozen once it has responded,
// so the promise is handed to waitUntil(), which keeps the instance alive until it settles (up to maxDuration).
function keepAlive(promise) {
  if (!promise || typeof promise.then !== 'function') return promise;
  if (process.env.VERCEL) {
    try { require('@vercel/functions').waitUntil(promise.catch((e) => console.error('[background]', e))); } catch (e) { console.error('[background] waitUntil unavailable:', e.message); }
  }
  return promise;
}
module.exports = { keepAlive };
