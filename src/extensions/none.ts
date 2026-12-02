import type { BillingClientExtension } from './types';

// Stand-in for `mm-billing/client` when the billing provider is not installed (next.config.ts).
// Self-hosted: no billing pages, no upgrade links, no credit balance.
const none: BillingClientExtension = {};
export default none;
