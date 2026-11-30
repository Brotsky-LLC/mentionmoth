import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { Button, useAction } from './ui';

type LogoProps = { projectId: string; competitorId: string; name: string };
const photoPath = (projectId: string, competitorId: string) =>
  `/projects/${encodeURIComponent(projectId)}/competitor-logos/${encodeURIComponent(competitorId)}`;
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase() || '?';
const eventName = 'mentionmoth:competitor-logo-saved';

export function CompetitorIcon({ projectId, competitorId, name, hasLogo }: LogoProps & { hasLogo?: boolean }) {
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [broken, setBroken] = useState(false);
  const path = photoPath(projectId, competitorId);
  useEffect(() => {
    const update = (event: Event) => {
      if ((event as CustomEvent).detail !== path) return;
      setBroken(false);
      setLoadedVersion(Date.now());
    };
    window.addEventListener(eventName, update);
    return () => window.removeEventListener(eventName, update);
  }, [path]);
  return (
    <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-[10px] font-semibold text-muted-foreground">
      {!broken && (hasLogo || !!loadedVersion)
        ? <img src={`/api${path}${loadedVersion ? '?v=' + loadedVersion : ''}`} className="size-full object-contain" loading="lazy" width={24} height={24} alt="" onError={() => setBroken(true)} />
        : initials(name)}
    </span>
  );
}

export function CompetitorLogoAction({ projectId, competitorId, name, onChanged }: LogoProps & { onChanged?: () => void }) {
  const { busy, run } = useAction();
  const [confirmed, setConfirmed] = useState(false);
  const [found, setFound] = useState(false);
  const path = photoPath(projectId, competitorId);
  if (found) return null;
  if (!confirmed) return <Button size="sm" variant="ghost" icon={<Search className="size-3.5" />} aria-label={`Find logo for ${name} with AI`} onClick={() => setConfirmed(true)}>Find logo</Button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Uses one scoring-model request and may charge OpenRouter.</span>
      <Button size="sm" loading={busy === path} onClick={async () => {
        const result = await run(path, () => api<{ found: boolean }>(path, { body: { confirmed: true } }), (result) => result.found ? 'Logo found' : 'No verifiable logo found');
        setConfirmed(false);
        if (result?.found) {
          setFound(true);
          window.dispatchEvent(new CustomEvent(eventName, { detail: path }));
          onChanged?.();
        }
      }}>Find with AI</Button>
      <Button size="sm" variant="ghost" disabled={busy === path} onClick={() => setConfirmed(false)}>Cancel</Button>
    </span>
  );
}
