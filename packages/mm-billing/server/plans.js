// What each organization plan allows. The live Stripe catalog (stripeLiveOrgConfig.js) and the
// sandbox catalog (stripeSandbox.js) must advertise the same numbers.
const projectLimits = Object.freeze({ free: 1, starter: 3, team: 10, agency: null });
// Agency has no approved monthly credit grant yet.
const monthlyCredits = Object.freeze({ free: null, starter: 400, team: 1000, agency: null });

const entitlements = Object.freeze({
  projectLimit: (plan) => Object.hasOwn(projectLimits, plan) ? projectLimits[plan] : 0,
  monthlyCredits: (plan) => Object.hasOwn(monthlyCredits, plan) ? monthlyCredits[plan] : null,
});

module.exports = { projectLimits, monthlyCredits, entitlements };
