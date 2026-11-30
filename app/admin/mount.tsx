'use client';
import dynamic from 'next/dynamic';

const AdminRoot = dynamic(() => import('../../src/AdminRoot'), { ssr: false });

export function AdminMount({ me, freeQuotaEnabled }: { me: string; freeQuotaEnabled: boolean }) {
  return <AdminRoot me={me} freeQuotaEnabled={freeQuotaEnabled} />;
}
