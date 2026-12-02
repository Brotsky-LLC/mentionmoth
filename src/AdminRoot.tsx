'use client';
// /admin (app/admin/page.tsx checks admin on the server; the API checks again).
import { ArrowLeft } from 'lucide-react';
import { AnalysisExportButton } from './components/AnalysisExportButton';
import { AccountButton } from './components/AccountButton';
import { ThemeToggle } from './components/ThemeToggle';
import { MothMark } from './components/MothLogo';
import { ToastProvider } from './components/ui';
import { FreeQuotaAdmin } from './views/FreeQuotaAdmin';
import { billingClient } from './extensions';
import { OwnedOrganizationsAdmin } from './views/OwnedOrganizationsAdmin';
import { AiRequestEconomicsAdmin } from './views/AiRequestEconomicsAdmin';
import { BillingEconomicsAdmin } from './views/BillingEconomicsAdmin';
import { AdminUsers } from './views/AdminUsers';

export default function AdminRoot({ me, freeQuotaEnabled }: { me: string; freeQuotaEnabled: boolean }) {
  return (
    <ToastProvider>
      <div className="min-h-svh bg-background">
        <header className="sticky top-0 z-10 border-b bg-background/90 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
            <a href="/app" className="flex items-center gap-2 font-semibold text-foreground no-underline">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[#543bc4]"><MothMark tone="mono-dark" size={22} title={null} /></span>MentionMoth
            </a>
            <span className="rounded-md bg-secondary px-2 py-0.5 font-medium text-muted-foreground text-xs">Admin</span>
            <ThemeToggle className="ms-auto" />
            <a href="/app" className="inline-flex items-center gap-1.5 text-muted-foreground text-sm no-underline hover:text-foreground"><ArrowLeft className="size-4" />Back to app</a>
            <div className="[&>div]:p-0"><AccountButton /></div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
          {freeQuotaEnabled && <FreeQuotaAdmin />}
          <OwnedOrganizationsAdmin />
          {billingClient().adminSections?.map((section) => <div key={section.id}>{section.render()}</div>)}
          <BillingEconomicsAdmin />
          <AiRequestEconomicsAdmin />
          <section aria-label="Analysis export" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
            <div>
              <h2 className="font-semibold">Analysis export</h2>
              <p className="text-sm text-muted-foreground">Download the complete project history as one ZIP.</p>
            </div>
            <AnalysisExportButton />
          </section>
          <AdminUsers me={me} />
        </main>
      </div>
    </ToastProvider>
  );
}
