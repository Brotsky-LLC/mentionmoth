const { randomUUID } = require('node:crypto');
const { expect, test } = require('bun:test');
const { db } = require('../../../../tests/unit/helpers');
const { liveAccount, livePlans } = require('../../server/stripeLiveOrgConfig');
const { checkoutMarker } = require('../../server/stripeLiveOrgCheckout');
const { validatePaidInvoice, recordPaidInvoiceGrant } = require('../../server/stripeLiveInvoiceGrant');

function payment() {
  const orgId = randomUUID(), id = randomUUID();
  const start = 1796083200;
  const end = start + 31 * 86400;
  const p = livePlans.starter;
  const attempt = { id, organization_id: orgId, plan: 'starter', price_id: p.price };
  const subscription = { id: 'sub_InvoicePilotFixture', livemode: true, customer: 'cus_InvoicePilotFixture',
    metadata: { mm_flow: checkoutMarker, mm_owned_org: orgId, mm_attempt: id, mm_plan: 'starter' },
    items: { has_more: false, data: [{ id: 'si_InvoicePilotFixture', quantity: 1, price: { id: p.price } }] } };
  const invoice = { id: 'in_InvoicePilotFixture', livemode: true, status: 'paid', billing_reason: 'subscription_create', amount_paid: p.cents,
    currency: 'usd', collection_method: 'charge_automatically', parent: { subscription_details: { subscription: subscription.id } }, customer: subscription.customer,
    lines: { has_more: false, data: [{ livemode: true, amount: p.cents, quantity: 1,
      pricing: { price_details: { price: p.price } },
      parent: { type: 'subscription_item_details', subscription_item_details: { subscription: subscription.id, subscription_item: 'si_InvoicePilotFixture', proration: false } },
      period: { start, end } }] } };
  return { accountId: liveAccount, invoice, subscription, attempt, orgId };
}
test('monthly grants require an exact live paid invoice and subscription line binding', () => {
  const f = payment();
  expect(validatePaidInvoice(f)).toMatchObject({ plan: 'starter', credits: 400, orgId: f.orgId });
  for (const patch of [{ accountId: 'acct_other' }, { orgId: randomUUID() },
    { invoice: { ...f.invoice, livemode: false } }, { invoice: { ...f.invoice, status: 'open' } },
    { invoice: { ...f.invoice, amount_paid: 0 } }, { invoice: { ...f.invoice, paid_out_of_band: true } }, { invoice: { ...f.invoice, lines: { has_more: false } } },
    { subscription: { ...f.subscription, metadata: {} } }, { subscription: { ...f.subscription, customer: 'cus_Other' } }]) {
    expect(validatePaidInvoice({ ...f, ...patch })).toBeNull();
  }
  const line = f.invoice.lines.data[0];
  expect(validatePaidInvoice({ ...f, invoice: { ...f.invoice, lines: { has_more: false,
    data: [{ ...line, pricing: { price_details: { price: livePlans.team.price } } }] } } })).toBeNull();
});
test('invoice grants are idempotent by invoice and billing period, and do not silently change the project plan', async () => {
  const f = payment();
  try {
    await db.prepare("INSERT INTO owned_organizations(id,name,slug) VALUES (?,?,?)").run(f.orgId, 'Synthetic invoice test', 'invoice-' + f.orgId);
    expect(await recordPaidInvoiceGrant(f)).toBe(false);
    await db.prepare(`INSERT INTO stripe_owned_live_checkout_attempts
      (id,organization_id,plan,price_id,expires_at,checkout_id,state) VALUES (?,?,?,?,?,'cs_live_InvoiceFixture','open')`)
      .run(f.attempt.id, f.orgId, f.attempt.plan, f.attempt.price_id, 1796090000);
    expect((await Promise.all([recordPaidInvoiceGrant(f), recordPaidInvoiceGrant(f)])).sort()).toEqual([false, true]);
    expect(await recordPaidInvoiceGrant({ ...f, invoice: { ...f.invoice, id: 'in_SamePeriodFixture' } })).toBe(false);
    const next = structuredClone(f);
    const line = next.invoice.lines.data[0];
    line.period = { start: line.period.end, end: line.period.end + 31 * 86400 };
    next.invoice.id = 'in_InvoicePilotRenewalFixture';
    next.invoice.billing_reason = 'subscription_cycle';
    expect(await recordPaidInvoiceGrant(next)).toBe(true);
    expect(await db.prepare('SELECT sum(check_credits)::int AS total FROM stripe_owned_live_invoice_grants WHERE organization_id=?').get(f.orgId))
      .toEqual({ total: 800 });
    expect(await db.prepare('SELECT project_plan FROM owned_organizations WHERE id=?').get(f.orgId)).toEqual({ project_plan: 'free' });
  } finally {
    await db.prepare('DELETE FROM stripe_owned_live_invoice_grants WHERE organization_id=?').run(f.orgId);
    await db.prepare('DELETE FROM stripe_owned_live_subscriptions WHERE organization_id=?').run(f.orgId);
    await db.prepare('DELETE FROM stripe_owned_live_checkout_attempts WHERE organization_id=?').run(f.orgId);
    await db.prepare('DELETE FROM owned_organizations WHERE id=?').run(f.orgId);
  }
});
