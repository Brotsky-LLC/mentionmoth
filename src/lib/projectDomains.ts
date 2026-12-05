// Client copy of lib/projectDomains.js: which hosts count as the project's own pages.
const strip = (value: unknown) => String(value ?? '').trim().toLowerCase()
  .replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '');

export function projectDomains(project: { target_domain?: string | null; extra_domains?: string[] | null }): string[] {
  return [...new Set([project.target_domain, ...(project.extra_domains ?? [])].map(strip).filter(Boolean))];
}

export function ownsHost(host: string, domains: string[]): boolean {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  return !!h && domains.some((d) => h === d || h.endsWith('.' + d));
}
