'use client';
// /admin (app/admin/page.tsx checks admin on the server; the API checks again).
// One section at a time, picked from a grouped sidebar. The section lives in the URL hash (#/people),
// so links and the browser's back button work; a bare #people works too. A page can take a sub-path: #/people/<email>.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Activity, ArrowLeft, BarChart3, Building2, CreditCard, Download, Gauge, Users } from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar,
} from '@coss/ui/components/sidebar';
import { Separator } from '@coss/ui/components/separator';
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
import { AdminPerson } from './views/AdminPerson';

type AdminPage = { id: string; label: string; icon: ComponentType<{ className?: string }>; render: (sub: string) => ReactNode };
type AdminGroup = { label: string; pages: AdminPage[] };

const humanize = (id: string) => id.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function adminGroups(me: string, freeQuotaEnabled: boolean): AdminGroup[] {
  const extensionPages: AdminPage[] = (billingClient().adminSections ?? []).map((section) => ({
    id: section.id, label: section.label ?? humanize(section.id), icon: section.icon ?? CreditCard, render: section.render,
  }));
  return [
    { label: 'Organizations', pages: [
      { id: 'organizations', label: 'Organizations', icon: Building2, render: () => <OwnedOrganizationsAdmin /> },
      ...(freeQuotaEnabled ? [{ id: 'free-runs', label: 'Free runs', icon: Gauge, render: () => <FreeQuotaAdmin /> }] : []),
    ] },
    { label: 'Billing & usage', pages: [
      ...extensionPages,
      { id: 'billing', label: 'Billing analytics', icon: BarChart3, render: () => <BillingEconomicsAdmin /> },
      { id: 'ai-requests', label: 'AI requests', icon: Activity, render: () => <AiRequestEconomicsAdmin /> },
    ] },
    { label: 'People & data', pages: [
      { id: 'people', label: 'People', icon: Users, render: (email) => (email ? <AdminPerson key={email} email={email} me={me} /> : <AdminUsers me={me} />) },
      { id: 'export', label: 'Analysis export', icon: Download, render: () => <AnalysisExport /> },
    ] },
  ];
}

const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const hashSection = () => (typeof window === 'undefined' ? '' : window.location.hash.replace(/^#\/?/, ''));

function useHashSection() {
  const [section, setSection] = useState(hashSection);
  useEffect(() => {
    const sync = () => setSection(hashSection());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return section;
}

export default function AdminRoot({ me, freeQuotaEnabled }: { me: string; freeQuotaEnabled: boolean }) {
  const groups = adminGroups(me, freeQuotaEnabled);
  const pages = groups.flatMap((group) => group.pages);
  const [section, ...rest] = useHashSection().split('/');
  const page = pages.find((p) => p.id === section) ?? pages[0];
  const sub = page.id === section ? safeDecode(rest.join('/')) : '';
  const group = groups.find((g) => g.pages.includes(page));

  useEffect(() => { document.title = `${sub || page.label} · Admin · MentionMoth`; }, [page.label, sub]);

  return (
    <ToastProvider>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton size="lg" render={<a href="/app" />} tooltip="MentionMoth" className="mm-flap-host">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#543bc4]"><MothMark tone="mono-dark" size={22} title={null} /></span>
                  <span className="grid leading-tight"><span className="font-semibold text-[15px] text-foreground tracking-tight">Mention<b className="font-bold">Moth</b></span><span className="text-muted-foreground text-xs">Admin console</span></span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <nav aria-label="Admin sections">
              {groups.filter((g) => g.pages.length).map((g) => <AdminNavGroup key={g.label} group={g} active={page.id} />)}
            </nav>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton render={<a href="/app" />} tooltip="Back to app"><ArrowLeft /><span>Back to app</span></SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <AccountButton />
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-4" />
            <span className="shrink-0 text-muted-foreground text-sm">Admin</span>
            {group && group.label !== page.label && <>
              <span aria-hidden="true" className="text-muted-foreground">/</span>
              <span className="hidden shrink-0 text-muted-foreground text-sm sm:inline">{group.label}</span>
            </>}
            <span aria-hidden="true" className="text-muted-foreground">/</span>
            {sub ? <>
              <a href={`#/${page.id}`} className="shrink-0 text-muted-foreground text-sm no-underline hover:text-foreground">{page.label}</a>
              <span aria-hidden="true" className="text-muted-foreground">/</span>
              <span className="truncate font-medium text-foreground text-sm" aria-current="page">{sub}</span>
            </> : <span className="truncate font-medium text-foreground text-sm" aria-current="page">{page.label}</span>}
            <ThemeToggle className="ms-auto" />
          </header>
          <main className="mx-auto w-full min-w-0 max-w-6xl px-4 pt-6 pb-16 sm:px-6 lg:px-8">
            <div key={page.id}>{page.render(sub)}</div>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </ToastProvider>
  );
}

function AdminNavGroup({ group, active }: { group: AdminGroup; active: string }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {group.pages.map(({ id, label, icon: Icon }) => (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton isActive={active === id} aria-current={active === id ? 'page' : undefined} tooltip={label}
                render={<a href={`#/${id}`} />} onClick={() => { if (isMobile) setOpenMobile(false); }}>
                <Icon /><span>{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function AnalysisExport() {
  return (
    <section aria-label="Analysis export" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-semibold text-lg">Analysis export</h2>
        <p className="text-muted-foreground text-sm">Download the complete project history as one ZIP.</p>
      </div>
      <AnalysisExportButton />
    </section>
  );
}
