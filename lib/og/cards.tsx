// Social share images (Open Graph and X cards) for mentionmoth.com and app.mentionmoth.com.
// One visual system, several templates. Each route's opengraph-image.tsx picks a template and passes its text;
// Next's ImageResponse (next/og) renders it to a 1200x630 PNG. The same file lives in both repos: keep them in sync.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const C = {
  bg: '#1e0c37', deep: '#150a28', paper: '#f7f4ff', dim: '#c9bfe6', faint: '#8f84b3',
  ink: '#1b1729', violet: '#6246ce', badge: '#543bc4', lilac: '#b6a3ff', mint: '#79e5db', line: 'rgba(182,163,255,0.28)',
};

const dir = join(process.cwd(), 'lib/og/assets');
const asset = (name: string) => readFileSync(join(dir, name));
const font = (file: string, weight: 500 | 700 | 800, name = 'Montserrat') => ({ name, data: asset(file), weight, style: 'normal' as const });
const FONTS = [
  font('Montserrat-Medium.ttf', 500), font('Montserrat-Bold.ttf', 700), font('Montserrat-ExtraBold.ttf', 800),
  font('DMMono-Medium.ttf', 500, 'DM Mono'),
];
const dataUri = (name: string, type: string) => `data:${type};base64,${asset(name).toString('base64')}`;
/** Mote the moth with the chat bubble, cut from the original share illustration (public/opengraph-image.png on mentionmoth.com). */
const MOTE = dataUri('mote.png', 'image/png');
const MOTE_CORNER = dataUri('mote-corner.png', 'image/png');
const BADGE = dataUri('badge.svg', 'image/svg+xml');

export type Card =
  | { template: 'home'; host?: string }
  | { template: 'page'; eyebrow: string; title: string; description?: string; host?: string }
  | { template: 'article'; eyebrow: string; title: string; description?: string; date?: string; byline?: string; host?: string }
  | {
      template: 'report'; brand: string; domain?: string; visibility: number | null; recommended: number | null;
      cited: number | null; models: { name: string; visibility: number | null }[]; updated?: string;
    };

/** Cut text to a length that fits the layout, at a word boundary. */
export function clip(text: string, max: number) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).replace(/[\s,.;:–—-]+$/, '')}…`;
}

/** Bigger type for short titles, smaller for long ones, so every title fits in three lines. */
export function titleSize(title: string, widthPx = 700) {
  const n = title.length * (700 / widthPx);
  return n <= 24 ? 76 : n <= 40 ? 66 : n <= 60 ? 56 : n <= 84 ? 48 : 42;
}

const pct = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '—' : `${Math.round(v * 100)}%`);

function Lockup({ size: s = 46 }: { size?: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: s * 0.3 }}>
      <img src={BADGE} width={s} height={s} style={{ borderRadius: s * 0.2 }} />
      <div style={{ fontSize: s * 0.86, fontWeight: 700, color: C.paper, letterSpacing: '-0.01em' }}>MentionMoth</div>
    </div>
  );
}

function Eyebrow({ children, color = C.mint }: { children: React.ReactNode; color?: string }) {
  return <div style={{ display: 'flex', fontFamily: 'DM Mono', fontSize: 22, letterSpacing: '0.12em', textTransform: 'uppercase', color }}>{children}</div>;
}

const Dots = ({ x, y }: { x: number; y: number }) => (
  <div style={{ position: 'absolute', left: x, top: y, display: 'flex', gap: 9 }}>
    {[0, 1, 2].map((i) => <div key={i} style={{ width: 7, height: 7, borderRadius: 7, background: C.lilac, opacity: 0.85 }} />)}
  </div>
);

/** Dark violet backdrop with the glow, orbit line and dots from the original artwork. */
function Frame({ children, orbit = false }: { children: React.ReactNode; orbit?: boolean }) {
  return (
    <div style={{
      width: '100%', height: '100%', display: 'flex', position: 'relative', overflow: 'hidden', fontFamily: 'Montserrat', color: C.paper,
      background: `radial-gradient(circle at 72% 45%, #3a1a66 0%, ${C.bg} 48%, ${C.deep} 100%)`,
    }}>
      {orbit && <div style={{ position: 'absolute', left: 330, top: 40, width: 1000, height: 520, borderRadius: 9999, border: `2px solid ${C.line}`, transform: 'rotate(-16deg)' }} />}
      {orbit && <div style={{ position: 'absolute', left: 552, top: 538, width: 16, height: 16, borderRadius: 16, background: C.mint, boxShadow: `0 0 18px ${C.mint}` }} />}
      {children}
    </div>
  );
}

/** Mote on the right edge. `shift` pushes it off-canvas so only the moth shows. The PNGs carry their own
 * faded edges (satori ignores mask-image), so Mote blends into any frame. `corner` is the small, top-faded cut. */
function Mote({ shift = 0, corner = false }: { shift?: number; corner?: boolean }) {
  const [src, width, height] = corner ? [MOTE_CORNER, 370, 360] : [MOTE, 647, 630];
  return <img src={src} width={width} height={height} style={{ position: 'absolute', right: -shift, bottom: 0 }} />;
}

function Home({ host = 'mentionmoth.com' }: { host?: string }) {
  return (
    <Frame orbit>
      <Mote />
      <Dots x={510} y={98} />
      <Dots x={372} y={484} />
      <div style={{ display: 'flex', flexDirection: 'column', padding: '0 0 0 80px', justifyContent: 'center', width: 720, height: '100%' }}>
        <Lockup size={52} />
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 44, fontSize: 58, fontWeight: 800, lineHeight: 1.06, letterSpacing: '-0.025em' }}>
          <div>Know when AI</div>
          <div style={{ color: C.mint }}>recommends you.</div>
        </div>
        <div style={{ marginTop: 40, fontSize: 30, fontWeight: 500, color: C.paper }}>{host}</div>
      </div>
    </Frame>
  );
}

function Page({ eyebrow, title, description, host = 'mentionmoth.com' }: Extract<Card, { template: 'page' }>) {
  const t = clip(title, 90);
  return (
    <Frame>
      <Mote shift={200} />
      <Dots x={1040} y={70} />
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 80px', width: 770, height: '100%' }}>
        <Lockup />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <Eyebrow>{eyebrow}</Eyebrow>
          <div style={{ marginTop: 18, fontSize: titleSize(t, 610), fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.025em' }}>{t}</div>
          {description && <div style={{ marginTop: 22, fontSize: 26, fontWeight: 500, lineHeight: 1.4, color: C.dim }}>{clip(description, 110)}</div>}
        </div>
        <div style={{ fontSize: 24, fontWeight: 500, color: C.faint }}>{host}</div>
      </div>
    </Frame>
  );
}

function Article({ eyebrow, title, description, date, byline, host = 'mentionmoth.com' }: Extract<Card, { template: 'article' }>) {
  const t = clip(title, 110);
  return (
    <Frame>
      <Mote corner shift={40} />
      <div style={{ position: 'absolute', left: 0, top: 0, width: 12, height: '100%', background: `linear-gradient(180deg, ${C.mint}, ${C.violet})` }} />
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '60px 80px', width: '100%', height: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Lockup size={42} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontFamily: 'DM Mono', fontSize: 20, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            <div style={{ color: C.ink, background: C.mint, padding: '7px 16px', borderRadius: 999 }}>{eyebrow}</div>
            {date && <div style={{ color: C.dim }}>{date}</div>}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: 860 }}>
          <div style={{ fontSize: titleSize(t, 860), fontWeight: 800, lineHeight: 1.1, letterSpacing: '-0.025em' }}>{t}</div>
          {description && <div style={{ marginTop: 22, fontSize: 25, fontWeight: 500, lineHeight: 1.42, color: C.dim, width: 780 }}>{clip(description, 140)}</div>}
        </div>
        <div style={{ display: 'flex', gap: 18, fontSize: 23, fontWeight: 500, color: C.faint }}>
          {byline && <div style={{ color: C.paper }}>{byline}</div>}
          {byline && <div>·</div>}
          <div>{host}</div>
        </div>
      </div>
    </Frame>
  );
}

function Report({ brand, domain, visibility, recommended, cited, models, updated }: Extract<Card, { template: 'report' }>) {
  const rows = [...models].sort((a, b) => (b.visibility ?? -1) - (a.visibility ?? -1)).slice(0, 5);
  const name = clip(brand, 40);
  return (
    <Frame>
      <div style={{ display: 'flex', width: '100%', height: '100%', padding: '58px 72px', gap: 56 }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 500 }}>
          <Lockup size={42} />
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <Eyebrow>AI visibility report</Eyebrow>
            <div style={{ marginTop: 14, fontSize: name.length > 22 ? 46 : 58, fontWeight: 800, lineHeight: 1.06, letterSpacing: '-0.02em' }}>{name}</div>
            {domain && <div style={{ marginTop: 10, fontSize: 24, fontWeight: 500, color: C.dim }}>{clip(domain, 40)}</div>}
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 22 }}>
            <div style={{ fontSize: 132, fontWeight: 800, lineHeight: 0.9, letterSpacing: '-0.04em', color: C.mint }}>{pct(visibility)}</div>
            <div style={{ display: 'flex', flexDirection: 'column', fontSize: 22, fontWeight: 500, color: C.dim, lineHeight: 1.3, paddingBottom: 6 }}>
              <div>of AI answers</div><div>{`mention ${clip(brand, 18)}`}</div>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, background: 'rgba(247,244,255,0.06)', border: `1.5px solid ${C.line}`, borderRadius: 28, padding: '34px 38px' }}>
          <div style={{ display: 'flex', gap: 16 }}>
            {[['Recommended', recommended], ['Cited', cited]].map(([label, v]) => (
              <div key={label as string} style={{ display: 'flex', flexDirection: 'column', flex: 1, background: 'rgba(98,70,206,0.28)', borderRadius: 18, padding: '16px 20px' }}>
                <div style={{ fontFamily: 'DM Mono', fontSize: 16, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.lilac }}>{label as string}</div>
                <div style={{ marginTop: 4, fontSize: 44, fontWeight: 800 }}>{pct(v as number | null)}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 15, marginTop: 26 }}>
            <div style={{ fontFamily: 'DM Mono', fontSize: 16, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.lilac }}>By assistant</div>
            {rows.map((m) => (
              <div key={m.name} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 170, fontSize: 20, fontWeight: 700, overflow: 'hidden', whiteSpace: 'nowrap' }}>{clip(m.name, 15)}</div>
                <div style={{ display: 'flex', flex: 1, height: 14, borderRadius: 14, background: 'rgba(247,244,255,0.1)' }}>
                  <div style={{ width: `${Math.max(2, Math.round((m.visibility ?? 0) * 100))}%`, height: 14, borderRadius: 14, background: `linear-gradient(90deg, ${C.violet}, ${C.mint})` }} />
                </div>
                <div style={{ width: 58, textAlign: 'right', fontFamily: 'DM Mono', fontSize: 19, color: C.dim }}>{pct(m.visibility)}</div>
              </div>
            ))}
            {!rows.length && <div style={{ fontSize: 22, color: C.dim }}>No answers yet.</div>}
          </div>
          {updated && <div style={{ marginTop: 'auto', fontSize: 18, fontWeight: 500, color: C.faint }}>{updated}</div>}
        </div>
      </div>
    </Frame>
  );
}

function element(card: Card) {
  switch (card.template) {
    case 'home': return <Home host={card.host} />;
    case 'page': return <Page {...card} />;
    case 'article': return <Article {...card} />;
    case 'report': return <Report {...card} />;
  }
}

/** Render a card. Pass the result straight back from an opengraph-image or twitter-image file. */
export function renderCard(card: Card, init?: ResponseInit) {
  return new ImageResponse(element(card), { ...size, fonts: FONTS, ...init });
}
