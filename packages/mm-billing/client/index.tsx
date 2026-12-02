// The billing provider's additions to the MentionMoth app UI (the app's src/extensions/types.ts).
import { CreditCard } from 'lucide-react';
import { orgAppHref, type BillingClientExtension } from '@mentionmoth/host';
import { PlansAndUsage } from './PlansAndUsage';
import { OrgBillingAdmin } from './OrgBillingAdmin';

const billing: BillingClientExtension = {
  pages: [{
    section: 'plans', label: 'Plans & usage', icon: CreditCard, allowWithoutKey: true, feature: 'billing',
    render: ({ organization, status }) => <div className="max-w-[1100px]"><PlansAndUsage quota={status?.free_quota} organization={organization} /></div>,
  }],
  adminSections: [{ id: 'organization-billing', render: () => <OrgBillingAdmin /> }],
  upgradeHref: (organizationSlug) => orgAppHref(organizationSlug, 'plans'),
  creditBalanceSection: 'plans',
};

export default billing;
