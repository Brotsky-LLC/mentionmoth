'use client';
import dynamic from 'next/dynamic';

// The dashboard is a client-only app (hash routing, browser APIs), so skip server rendering.
const AppRoot = dynamic(() => import('../../../src/AppRoot'), { ssr: false });

export function AppMount({ admin }: { admin: boolean }) {
  return <AppRoot admin={admin} />;
}
