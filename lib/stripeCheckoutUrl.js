/** Validate Stripe's hosted Checkout URL.
 * @param {URL} url
 * @param {string} [sessionId] Session returned by Stripe, when checked on the server.
 */
function isStripeCheckoutUrl(url, sessionId) {
  if (url.origin !== 'https://checkout.stripe.com' || url.username || url.password) return false;
  const match = /^\/(?:c|g)\/pay\/(cs_(?:test|live)_[A-Za-z0-9_]+)$/.exec(url.pathname);
  return !!match && (sessionId === undefined || match[1] === sessionId);
}

module.exports = { isStripeCheckoutUrl };
