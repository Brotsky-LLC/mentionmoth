// Server-only, versioned Stripe catalog identifiers. IDs aren't credentials.
// Do not copy sandbox IDs to live; verify new prices in the correct mode.
const catalog = Object.freeze({
  sandbox: Object.freeze({
    starter: 'price_1UhMkIEl3cj1C8zhJWPsshgs',
    team: 'price_1UhMknEl3cj1C8zhcMJabf5C',
    agency: 'price_1UhbjDEl3cj1C8zhOZeblhZA',
    credits100: 'price_1UhMlrEl3cj1C8zh7e5M2SA8', // Reserved; no pack checkout exists.
  }),
  live: Object.freeze({}),
});

function subscriptionPrices(mode) {
  if (!Object.hasOwn(catalog, mode)) return null;
  const { starter, team } = catalog[mode];
  if (starter === team || ![starter, team].every((id) => /^price_[A-Za-z0-9]+$/.test(id || ''))) return null;
  return Object.freeze({ starter, team });
}

function ownedSandboxSubscriptionPrices() {
  const { starter, team, agency } = catalog.sandbox;
  if (new Set([starter, team, agency]).size !== 3 || ![starter, team, agency].every(id => /^price_[A-Za-z0-9]+$/.test(id))) return null;
  return Object.freeze({ starter, team, agency });
}

module.exports = { catalog, subscriptionPrices, ownedSandboxSubscriptionPrices };
