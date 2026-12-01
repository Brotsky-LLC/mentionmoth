'use client';

import { useState } from 'react';
import { cn } from '../lib/cn';

export function ProjectIcon({ project, size = 'normal' }: {
  project: { id: string; name: string; target_domain?: string | null };
  size?: 'normal' | 'small';
}) {
  const src = project.target_domain && `/api/projects/${encodeURIComponent(project.id)}/icon?site=${encodeURIComponent(project.target_domain)}`;
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const initial = Array.from(project.name.trim())[0]?.toUpperCase() || '?';
  return (
    <span data-testid="project-icon" aria-hidden="true" className={cn('relative grid shrink-0 place-items-center overflow-hidden bg-muted font-semibold text-muted-foreground',
      size === 'small' ? 'size-4 rounded text-[9px]' : 'size-8 rounded-lg text-sm')}>
      {(!src || loadedSrc !== src || failedSrc === src) && <span data-testid="project-icon-fallback">{initial}</span>}
      {src && failedSrc !== src && (
        // eslint-disable-next-line @next/next/no-img-element -- authenticated icon endpoint; don't route via a public image optimizer
        <img key={src} alt="" src={src} draggable={false} loading="lazy" onLoad={() => setLoadedSrc(src)} onError={() => setFailedSrc(src)}
          className={cn('absolute inset-0 size-full object-contain', loadedSrc !== src && 'invisible')} />
      )}
    </span>
  );
}
