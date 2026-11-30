import { Printer } from 'lucide-react';
import { MothLogo } from './components/MothLogo';
import { ReportDocument, type ReportData } from './components/ReportDocument';
import { Button } from './components/ui';

/** The report as people outside MentionMoth see it from a share link (/r/<token>). */
export default function PublicReport({ data }: { data: ReportData }) {
  return (
    <div className="min-h-dvh bg-background px-4 py-6 print:bg-white print:p-0">
      <div className="mx-auto max-w-[900px]">
        <div className="no-print mb-4 flex items-center justify-between gap-2">
          <a href="https://mentionmoth.com" className="no-underline" aria-label="MentionMoth"><MothLogo height={28} /></a>
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()}>Print / Save as PDF</Button>
        </div>
        <ReportDocument data={data} />
        <p className="no-print mt-4 text-center text-xs text-muted-foreground">
          Shared with <a href="https://mentionmoth.com">MentionMoth</a>, which tracks when AI assistants recommend your brand.
        </p>
      </div>
    </div>
  );
}
