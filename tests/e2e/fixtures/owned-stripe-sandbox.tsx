import { useState } from 'react';
import { AppCtx, useApp } from '../../../src/lib/app';
import type { ProjectUsage } from '../../../src/lib/projectPlan';
import { createRoot } from 'react-dom/client';
import { PlansAndUsage } from '../../../src/views/PlansAndUsage';

const el = document.getElementById('fixture')!;
const slug = el.dataset.slug!;
function Fixture() {
  const context = useApp();
  const [usage, setUsage] = useState<ProjectUsage>({ plan: 'free', used: 2, limit: 1 });
  const reloadProjects = async () => setUsage(await (await fetch('/fixture/organization-usage')).json());
  return <AppCtx.Provider value={{ ...context, reloadProjects }}>
    <PlansAndUsage organization={{
      slug, name: slug === 'brotsky' ? 'Brotsky' : 'AEGIS', role: el.dataset.role === 'member' ? 'member' : 'owner', usage,
    }} />
  </AppCtx.Provider>;
}
createRoot(el).render(<Fixture />);
