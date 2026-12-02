import { useState } from 'react';
import { AppCtx, useApp } from '@mentionmoth/host';
import type { ProjectUsage } from '@mentionmoth/host';
import { createRoot } from 'react-dom/client';
import { PlansAndUsage } from '../../../client/PlansAndUsage';

const el = document.getElementById('fixture')!;
const slug = el.dataset.slug!;
function Fixture() {
  const context = useApp();
  const initialPlan = el.dataset.plan === 'starter' ? 'starter' : 'free';
  const [usage, setUsage] = useState<ProjectUsage>({ plan: initialPlan, used: 2, limit: initialPlan === 'starter' ? 3 : 1 });
  const reloadProjects = async () => setUsage(await (await fetch('/fixture/organization-usage')).json());
  return <AppCtx.Provider value={{ ...context, reloadProjects }}>
    <PlansAndUsage organization={{
      slug, name: slug === 'brotsky' ? 'Brotsky' : 'AEGIS', role: el.dataset.role === 'member' ? 'member' : 'owner', usage,
    }} />
  </AppCtx.Provider>;
}
createRoot(el).render(<Fixture />);
