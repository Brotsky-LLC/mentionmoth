import type { Metadata } from 'next';
import { AppMount } from './mount';

export const metadata: Metadata = { title: 'App', robots: { index: false } };

export default function AppPage() {
  return <AppMount />;
}
