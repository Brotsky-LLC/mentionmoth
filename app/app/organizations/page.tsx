import type { Metadata } from 'next';
import { renderOrganizationPage, type OrganizationPageProps } from './render';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Organizations', robots: { index: false } };

export default function OrganizationsPage(props: OrganizationPageProps) {
  return renderOrganizationPage(props, 'overview');
}
