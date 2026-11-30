// A paired run must be able to toggle the external web tool. A model's catalog
// capabilities are optional, but known no-tool and always-search models aren't comparable.
function canCompareWebTool(model) {
  return (model.web_mode || 'tool') === 'tool'
    && model.supports_tools !== false
    && !/^(~?perplexity\/|auto:perplexity$)|:online$/i.test(model.id);
}

module.exports = { canCompareWebTool };
