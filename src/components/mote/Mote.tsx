'use client';
// Mote, the MentionMoth mascot. Renders the kit's artwork (poses.generated.ts) unchanged, inline, so its named
// groups can be animated. Rules for use:
//   - Only for onboarding / first empty state (hello), a check that is actually running (search) and a finished
//     check that actually found a mention (found). hover, think and sleep are available but unused.
//   - Never for errors, never as the only way a state is shown: keep the status text next to it.
//   - Decorative by default (aria-hidden). Pass `label` only when no adjacent text says the same thing.
// Motion (subtle, borrowed from the kit's mote-animated.svg) is opt-in and off under prefers-reduced-motion.
// Changing `pose` crossfades between the two SVGs; paths are never morphed.
import { useEffect, useId, useRef, useState } from 'react';
import { MOTE_POSES, type MotePose } from './poses.generated';

export type { MotePose };
export type MoteMotion = 'bob' | 'flutter' | 'blink' | 'wave';

/** Prefix every id (and references to it) so several inline SVGs can share a document; keep the part name. */
export function prefixIds(markup: string, prefix: string) {
  return markup
    .replace(/\bid="([^"]+)"/g, (_m, id) => `id="${prefix}-${id}" data-part="${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_m, id) => `url(#${prefix}-${id})`)
    .replace(/\bhref="#([^"]+)"/g, (_m, id) => `href="#${prefix}-${id}"`);
}

const FADE_MS = 240;

export function Mote({ pose, size = 96, motion = [], label, className = '' }: {
  pose: MotePose;
  size?: number;
  motion?: MoteMotion[];
  /** Accessible name. Omit when nearby text already conveys the state (the usual case). */
  label?: string;
  className?: string;
}) {
  const base = `mote${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [layers, setLayers] = useState<{ pose: MotePose; key: number; leaving?: boolean }[]>([{ pose, key: 0 }]);
  const next = useRef(1);
  useEffect(() => {
    setLayers((ls) => {
      const top = ls[ls.length - 1];
      if (top.pose === pose && !top.leaving) return ls;
      return [...ls.filter((l) => !l.leaving).map((l) => ({ ...l, leaving: true })), { pose, key: next.current++ }];
    });
    const t = setTimeout(() => setLayers((ls) => ls.filter((l) => !l.leaving)), FADE_MS);
    return () => clearTimeout(t);
  }, [pose]);

  return (
    <span
      className={`mote ${className}`}
      data-motion={motion.join(' ') || undefined}
      style={{ width: size, height: size }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {layers.map((l) => (
        <svg
          key={l.key}
          className="mote-layer"
          data-pose={l.pose}
          data-leaving={l.leaving || undefined}
          viewBox={MOTE_POSES[l.pose].viewBox}
          width={size}
          height={size}
          focusable="false"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: prefixIds(MOTE_POSES[l.pose].inner, `${base}-${l.key}`) }}
        />
      ))}
    </span>
  );
}
