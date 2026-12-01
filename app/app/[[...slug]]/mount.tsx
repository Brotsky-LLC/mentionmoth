'use client';
import dynamic from 'next/dynamic';
import type { ComponentProps } from 'react';
import type Root from '../../../src/AppRoot';

// The dashboard is a client-only app (hash routing, browser APIs), so skip server rendering.
const AppRoot = dynamic(() => import('../../../src/AppRoot'), { ssr: false });

export function AppMount(props: ComponentProps<typeof Root>) {
  return <AppRoot {...props} />;
}
