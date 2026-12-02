// Provider calls still use preview estimates, not durable credit reservations.
// Fail closed rather than accept money and display unusable credits. The
// invoice ledger, settlement, renewal/cancel handling and hosted request
// admission must ship together before this capability can return true.
function admitsPaidProviderRequests() {
  return false;
}

module.exports = { admitsPaidProviderRequests };
