import { useEffect, useMemo, useRef } from 'react';
import { highlightIn, renderMarkdown } from '../lib/markdown';
import { cn } from '../lib/cn';

/** Sanitized Markdown with brand (green) / competitor (amber) highlighting. */
export function Markdown({ md, brand = [], competitors = [], className, variant }: { md: string; brand?: string[]; competitors?: string[]; className?: string; variant?: 'default' | 'report' }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => renderMarkdown(md, variant), [md, variant]);
  const key = brand.join('|') + '#' + competitors.join('|');
  useEffect(() => { if (ref.current) highlightIn(ref.current, brand, competitors); }, [html, key]);
  return <div ref={ref} className={cn('prose-answer', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
