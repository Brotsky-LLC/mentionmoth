import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { currentAccess } from '../../lib/currentAccess';
import { AdminMount } from './mount';
import { getAppDeployment } from '../../lib/appDeployment';
import { DeployUpdateNotifier } from '../../src/components/DeployUpdateNotifier';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };
export const dynamic = 'force-dynamic';

// Admins only (lib/access.js decide()). Everyone else gets a plain 404: the page doesn't advertise itself.
export default async function AdminPage() {
  const access = await currentAccess();
  const hosted = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_TARGET_ENV);
  if (!access.ok || !access.admin || (hosted && access.local)) notFound();
  return <>
    <AdminMount me={access.email || 'local'} freeQuotaEnabled={!!access.orgId} />
    <DeployUpdateNotifier deployment={getAppDeployment()} />
  </>;
}
