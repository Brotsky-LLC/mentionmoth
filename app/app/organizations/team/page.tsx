import type { Metadata } from 'next';
import { renderOrganizationPage, type OrganizationPageProps } from '../render';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Organization team', robots: { index: false } };

export default function TeamPage(props: OrganizationPageProps) {
  return renderOrganizationPage(props, 'team');
}
