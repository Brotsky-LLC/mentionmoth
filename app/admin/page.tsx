import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { currentAccess } from '../../lib/currentAccess';
import { AdminMount } from './mount';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };
export const dynamic = 'force-dynamic';

// Admins only (lib/access.js decide()). Everyone else gets a plain 404: the page doesn't advertise itself.
export default async function AdminPage() {
  const access = await currentAccess();
  if (!access.ok || !access.admin) notFound();
  return <AdminMount me={access.email || 'local'} freeQuotaEnabled={!!access.orgId} />;
}
