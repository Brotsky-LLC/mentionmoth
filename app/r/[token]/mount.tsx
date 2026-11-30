'use client';
import dynamic from 'next/dynamic';
import type { ReportData } from '../../../src/components/ReportDocument';

// Charts and Markdown use browser APIs, so render on the client (the data comes from the server page).
const PublicReport = dynamic(() => import('../../../src/PublicReport'), { ssr: false });

export function PublicReportMount({ data }: { data: ReportData }) {
  return <PublicReport data={data} />;
}
