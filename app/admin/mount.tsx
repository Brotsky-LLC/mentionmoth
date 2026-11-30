'use client';
import dynamic from 'next/dynamic';

const AdminRoot = dynamic(() => import('../../src/AdminRoot'), { ssr: false });

export function AdminMount({ me }: { me: string }) {
  return <AdminRoot me={me} />;
}
