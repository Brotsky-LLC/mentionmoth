const db = require('./db');

const tokenCount = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : null;
const reportedCost = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

async function saveProviderAttempt({ projectId, feature, requestedModel, webSearchRequested, started, status, result, ok }) {
  const usage = result?.usage;
  const model = typeof result?.model === 'string' && result.model ? result.model : requestedModel;
  // Only record metadata. Prompts, answers, credentials and provider errors
  // belong outside this ledger. A telemetry failure must never retry a paid request.
  try {
    // Keep telemetry out of any caller transaction.
    await db.pool.query(`INSERT INTO ai_provider_attempts
      (project_id, feature, model, web_search_requested, created_at, http_status, succeeded, input_tokens, output_tokens, cost_usd)
      VALUES ((SELECT id FROM projects WHERE id=$1), $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [projectId ?? null, feature, model.slice(0, 250), webSearchRequested, started.toISOString(), status, ok,
        tokenCount(usage?.prompt_tokens ?? usage?.input_tokens), tokenCount(usage?.completion_tokens ?? usage?.output_tokens),
        reportedCost(usage?.cost)]);
  } catch {
    console.warn('[billing] Could not save provider attempt metadata.');
  }
}

module.exports = { saveProviderAttempt, reportedCost };
