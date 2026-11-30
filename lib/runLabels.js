// Presentation only: an opaque run ID belongs in links, API requests, and keys, never as a label.
function runNumberLabel(number, fallback = '—') {
  return Number.isSafeInteger(number) && number > 0 ? `#${number}` : fallback;
}

function runReference(number, label = 'Run') {
  const suffix = runNumberLabel(number, '');
  return suffix ? `${label} ${suffix}` : label;
}

module.exports = { runNumberLabel, runReference };
