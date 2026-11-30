'use client';
import { useEffect, useRef } from 'react';
// MentionMoth logo with flapping wings. Generated from the brand kit SVGs (logos/MentionMoth.svg).
// The wings flap a few beats when the logo appears and again on hover of the nearest `.mm-flap-host`
// (or the logo itself). Static for prefers-reduced-motion. Animation CSS lives in src/styles.css (.mm-moth).
const UPPER = 'M49 56 C41 39 25 27 8 25 C5 25 3 27 4 30 C7 46 15 58 27 63 L20 73 Q19 76 23 76 C33 75 44 67 49 56 Z M20 42 H30 A2.8 2.8 0 0 1 30 47.6 H20 A2.8 2.8 0 0 1 20 42 Z M25 51 H35 A2.8 2.8 0 0 1 35 56.6 H25 A2.8 2.8 0 0 1 25 51 Z';
const LOWER = 'M46.2 65 C39 75 30 79 23 81 C21 82 20 84 22 86 C30 94 46 90 50 79 C52 74 51 69 49 65 Q48 63 46.2 65 Z';
const BODY = 'M54.4 50 C54.6 48.6 55.2 47.6 56 47.6 C56.8 47.6 57.4 48.6 57.6 50 L59.1 58 C60.2 64.4 58.7 74 56 80 C53.3 74 51.8 64.4 52.9 58 Z';
const ANTENNAE = 'M55 47 C54 38 50 32 45 28 Q43.2 26.6 44.6 25 Q46 23.6 47.6 24.9 C51.3 27.6 54.3 31 56 35 C57.7 31 60.7 27.6 64.4 24.9 Q66 23.6 67.4 25 Q68.8 26.6 67 28 C62 32 58 38 57 47 Z';
const WORDMARK = 'M134.38 44.15H147.97L160.67 78.86H160.88L173.44 44.15H187.1V93H178.47V53.74H178.34L163.5 93H157.43L142.8 53.74H142.66V93H134.38Z M219.12 73.13Q219.12 71.54 218.67 70.09Q218.22 68.64 217.26 67.54Q216.29 66.44 214.81 65.78Q213.32 65.12 211.32 65.12Q207.6 65.12 205.01 67.37Q202.42 69.61 202.15 73.13ZM227.4 76.85Q227.4 77.41 227.4 77.96Q227.4 78.51 227.33 79.06H202.15Q202.28 80.86 203.08 82.34Q203.87 83.82 205.18 84.89Q206.49 85.96 208.15 86.58Q209.81 87.2 211.6 87.2Q214.7 87.2 216.84 86.07Q218.98 84.93 220.36 82.93L225.88 87.34Q220.98 93.97 211.67 93.97Q207.8 93.97 204.56 92.76Q201.32 91.55 198.94 89.34Q196.56 87.14 195.21 83.93Q193.87 80.72 193.87 76.65Q193.87 72.64 195.21 69.37Q196.56 66.09 198.9 63.78Q201.25 61.47 204.46 60.19Q207.67 58.91 211.39 58.91Q214.84 58.91 217.77 60.05Q220.71 61.19 222.85 63.43Q224.99 65.68 226.19 69.02Q227.4 72.37 227.4 76.85Z M233.75 59.88H241.62V65.19H241.76Q242.86 62.71 245.59 60.81Q248.31 58.91 252.04 58.91Q255.28 58.91 257.59 60.05Q259.91 61.19 261.39 63.05Q262.87 64.92 263.56 67.33Q264.25 69.75 264.25 72.3V93H255.97V74.65Q255.97 73.2 255.76 71.61Q255.56 70.02 254.87 68.75Q254.18 67.47 252.97 66.64Q251.76 65.81 249.76 65.81Q247.76 65.81 246.31 66.61Q244.86 67.4 243.93 68.64Q243 69.88 242.52 71.51Q242.03 73.13 242.03 74.78V93H233.75Z M267.5 66.5V59.88H273.3V50.29H281.44V59.88H289.72V66.5H281.44V81.89Q281.44 84.1 282.23 85.55Q283.03 87 285.79 87Q286.61 87 287.58 86.82Q288.55 86.65 289.31 86.31L289.58 92.79Q288.48 93.21 286.96 93.45Q285.44 93.69 284.06 93.69Q280.75 93.69 278.68 92.76Q276.61 91.83 275.4 90.21Q274.19 88.58 273.75 86.48Q273.3 84.38 273.3 81.96V66.5Z M294.21 59.88H302.49V93H294.21ZM293.04 48.63Q293.04 46.63 294.52 45.15Q296 43.66 298.28 43.66Q300.56 43.66 302.11 45.08Q303.66 46.49 303.66 48.63Q303.66 50.77 302.11 52.19Q300.56 53.6 298.28 53.6Q296 53.6 294.52 52.12Q293.04 50.63 293.04 48.63Z M308.98 76.3Q308.98 72.37 310.4 69.16Q311.81 65.95 314.23 63.67Q316.64 61.4 319.95 60.16Q323.26 58.91 326.99 58.91Q330.72 58.91 334.03 60.16Q337.34 61.4 339.76 63.67Q342.17 65.95 343.59 69.16Q345 72.37 345 76.3Q345 80.23 343.59 83.48Q342.17 86.72 339.76 89.03Q337.34 91.34 334.03 92.66Q330.72 93.97 326.99 93.97Q323.26 93.97 319.95 92.66Q316.64 91.34 314.23 89.03Q311.81 86.72 310.4 83.48Q308.98 80.23 308.98 76.3ZM317.4 76.3Q317.4 78.23 317.99 80.17Q318.57 82.1 319.75 83.62Q320.92 85.13 322.71 86.1Q324.51 87.07 326.99 87.07Q329.47 87.07 331.27 86.1Q333.06 85.13 334.24 83.62Q335.41 82.1 336 80.17Q336.58 78.23 336.58 76.3Q336.58 74.37 336 72.47Q335.41 70.58 334.24 69.06Q333.06 67.54 331.27 66.61Q329.47 65.68 326.99 65.68Q324.51 65.68 322.71 66.61Q320.92 67.54 319.75 69.06Q318.57 70.58 317.99 72.47Q317.4 74.37 317.4 76.3Z M351.35 59.88H359.22V65.19H359.36Q360.46 62.71 363.19 60.81Q365.91 58.91 369.64 58.91Q372.88 58.91 375.19 60.05Q377.5 61.19 378.99 63.05Q380.47 64.92 381.16 67.33Q381.85 69.75 381.85 72.3V93H373.57V74.65Q373.57 73.2 373.36 71.61Q373.16 70.02 372.47 68.75Q371.78 67.47 370.57 66.64Q369.36 65.81 367.36 65.81Q365.36 65.81 363.91 66.61Q362.46 67.4 361.53 68.64Q360.6 69.88 360.12 71.51Q359.63 73.13 359.63 74.78V93H351.35Z M435.73 93 436 58.43H435.8L423.1 93H414.82L402.47 58.43H402.26L402.54 93H391.43V44.15H408.2L419.31 75.47H419.58L430.21 44.15H447.25V93Z M491.34 75.68Q491.34 79.89 489.82 83.31Q488.3 86.72 485.68 89.1Q483.06 91.48 479.61 92.79Q476.16 94.1 472.22 94.1Q468.36 94.1 464.88 92.79Q461.39 91.48 458.8 89.1Q456.22 86.72 454.7 83.31Q453.18 79.89 453.18 75.68Q453.18 71.47 454.7 68.09Q456.22 64.71 458.8 62.36Q461.39 60.02 464.88 58.78Q468.36 57.53 472.22 57.53Q476.16 57.53 479.61 58.78Q483.06 60.02 485.68 62.36Q488.3 64.71 489.82 68.09Q491.34 71.47 491.34 75.68ZM480.44 75.68Q480.44 74.03 479.88 72.44Q479.33 70.85 478.3 69.64Q477.26 68.44 475.74 67.68Q474.22 66.92 472.22 66.92Q470.22 66.92 468.7 67.68Q467.19 68.44 466.19 69.64Q465.19 70.85 464.67 72.44Q464.15 74.03 464.15 75.68Q464.15 77.34 464.67 78.92Q465.19 80.51 466.22 81.79Q467.26 83.06 468.77 83.82Q470.29 84.58 472.29 84.58Q474.29 84.58 475.81 83.82Q477.33 83.06 478.37 81.79Q479.4 80.51 479.92 78.92Q480.44 77.34 480.44 75.68Z M508.99 67.12V80.23Q508.99 82.65 509.93 83.86Q510.86 85.06 513.27 85.06Q514.1 85.06 515.03 84.93Q515.96 84.79 516.58 84.51L516.72 92.79Q515.55 93.21 513.76 93.52Q511.96 93.83 510.17 93.83Q506.72 93.83 504.37 92.97Q502.03 92.1 500.61 90.48Q499.2 88.86 498.58 86.62Q497.95 84.38 497.95 81.61V67.12H492.43V58.64H497.89V49.6H508.99V58.64H517.07V67.12Z M543.21 93V74.37Q543.21 72.92 543.01 71.61Q542.8 70.3 542.21 69.3Q541.63 68.3 540.66 67.71Q539.69 67.12 538.18 67.12Q535.21 67.12 533.62 69.23Q532.03 71.33 532.03 74.44V93H520.72V40.84H532.03V62.98H532.17Q533.35 60.91 535.9 59.29Q538.45 57.67 542.04 57.67Q545.56 57.67 547.94 58.91Q550.32 60.16 551.8 62.12Q553.29 64.09 553.94 66.64Q554.6 69.19 554.6 71.75V93Z';
const MIRROR = 'translate(112 0) scale(-1 1)';

/** Flap on mount, and again when the pointer enters the logo or its closest `.mm-flap-host`. */
function useFlap(enabled: boolean) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    const moth = svg?.querySelector<SVGGElement>('.mm-moth');
    if (!svg || !moth || !enabled) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const play = () => {
      moth.classList.remove('is-flapping');
      void svg.getBoundingClientRect(); // reflow so the animation restarts
      moth.classList.add('is-flapping');
    };
    const done = (e: AnimationEvent) => { if (e.animationName === 'mm-flap' && (e.target as Element).classList.contains('mm-wing-r')) moth.classList.remove('is-flapping'); };
    const host = svg.closest<HTMLElement>('.mm-flap-host') || svg;
    play();
    host.addEventListener('pointerenter', play);
    moth.addEventListener('animationend', done as EventListener);
    return () => { host.removeEventListener('pointerenter', play); moth.removeEventListener('animationend', done as EventListener); };
  }, [enabled]);
  return ref;
}

type Tone = 'light' | 'dark' | 'mono-light' | 'mono-dark';
const COLORS: Record<Tone, { moth: string; word: string }> = {
  light: { moth: '#6246CE', word: '#1B1729' },       // on Paper / white
  dark: { moth: '#B6A3FF', word: '#F7F4FF' },        // on Night / Ink
  'mono-light': { moth: '#1B1729', word: '#1B1729' },
  'mono-dark': { moth: '#FFFFFF', word: '#FFFFFF' },
};

function Moth({ fill, loop = false }: { fill: string; loop?: boolean }) {
  return (
    <g className={loop ? 'mm-moth is-looping' : 'mm-moth'} fill={fill}>
      <g className="mm-wing mm-wing-l">
        <path fillRule="evenodd" d={UPPER} />
        <path fillRule="evenodd" d={LOWER} />
      </g>
      <g className="mm-wing mm-wing-r">
        <path fillRule="evenodd" transform={MIRROR} d={UPPER} />
        <path fillRule="evenodd" transform={MIRROR} d={LOWER} />
      </g>
      <path className="mm-body" fillRule="evenodd" d={BODY} />
      <path className="mm-body" fillRule="evenodd" d={ANTENNAE} />
    </g>
  );
}

/** The moth alone (use below 160px wide, per the brand guide). */
export function MothMark({ tone = 'light', size = 32, flap = true, loop = false, className, title = 'MentionMoth' }: {
  tone?: Tone | 'current'; size?: number; flap?: boolean;
  /** Flap continuously, as a loading indicator (static under prefers-reduced-motion). */
  loop?: boolean;
  className?: string; title?: string | null;
}) {
  const ref = useFlap(flap && !loop);
  return (
    <svg ref={ref} viewBox="0 0 112 112" width={size} height={size} className={className} role={title ? 'img' : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true}>
      <g transform="translate(0 -1)"><Moth fill={tone === 'current' ? 'currentColor' : COLORS[tone].moth} loop={loop} /></g>
    </svg>
  );
}

/** Primary lockup: moth + wordmark. */
export function MothLogo({ tone = 'light', height = 32, flap = true, className, title = 'MentionMoth' }: {
  tone?: Tone; height?: number; flap?: boolean; className?: string; title?: string | null;
}) {
  const ref = useFlap(flap);
  return (
    <svg ref={ref} viewBox="0 0 576 130" height={height} width={(height * 576) / 130} className={className} role={title ? 'img' : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true}>
      <g transform="translate(13 6)"><Moth fill={COLORS[tone].moth} /></g>
      <path fill={COLORS[tone].word} d={WORDMARK} />
    </svg>
  );
}
