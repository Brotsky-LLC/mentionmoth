// Preview policy: one check credit per cent of estimated provider cost, rounded
// up per answer to a quarter credit. Quoted units are not debits or money.
const QUARTERS_PER_DOLLAR = 400;

function estimateQuarterCredits(estimatedUsd) {
  if (!Number.isFinite(estimatedUsd) || estimatedUsd < 0) return null;
  const scaled = estimatedUsd * QUARTERS_PER_DOLLAR;
  if (scaled > Number.MAX_SAFE_INTEGER) return null;
  if (scaled === 0) return 0;
  // Let a floating-point artifact at an exact boundary round as intended.
  const nearest = Math.round(scaled);
  return nearest > 0 && Math.abs(scaled - nearest) <= Number.EPSILON * nearest
    ? nearest
    : Math.ceil(scaled);
}

const AI_FEATURE_MIN_QUARTERS = Object.freeze({ scoring: 1, summary: 4 });

function featureQuarterCredits(kind, estimatedUsd) {
  if (!Object.hasOwn(AI_FEATURE_MIN_QUARTERS, kind)) return null;
  const quarters = estimateQuarterCredits(estimatedUsd);
  return quarters == null ? null : Math.max(AI_FEATURE_MIN_QUARTERS[kind], quarters);
}

module.exports = { estimateQuarterCredits, featureQuarterCredits, AI_FEATURE_MIN_QUARTERS };
