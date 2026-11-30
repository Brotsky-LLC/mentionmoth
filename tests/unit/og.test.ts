import { expect, test } from 'bun:test';
import { clip, renderCard, titleSize, type Card } from '../../lib/og/cards';

const png = async (card: Card) => Buffer.from(await renderCard(card).arrayBuffer());

test('every share card template renders a 1200x630 PNG', async () => {
  const cards: Card[] = [
    { template: 'home' },
    { template: 'page', eyebrow: 'Pricing', title: 'Pricing', description: 'Bring your own OpenRouter key.' },
    { template: 'article', eyebrow: 'Blog', date: 'Nov 30, 2026', title: 'How Pied Piper won the middle-out answer', description: 'Notes.' },
    { template: 'report', brand: 'Pied Piper', domain: 'piedpiper.com', visibility: 0.62, recommended: 0.41, cited: null, models: [{ name: 'Claude', visibility: 0.7 }] },
    { template: 'report', brand: 'Hooli', visibility: null, recommended: null, cited: null, models: [] },
  ];
  for (const card of cards) {
    const out = await png(card);
    expect(out.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([out.readUInt32BE(16), out.readUInt32BE(20)]).toEqual([1200, 630]);
  }
}, 30_000);

test('long titles are clipped at a word and get smaller type', () => {
  const long = 'How to measure whether ChatGPT, Claude, Gemini, Grok and Perplexity recommend your brand to buyers in 2027 and beyond';
  const cut = clip(long, 60);
  expect(cut.length).toBeLessThanOrEqual(60);
  expect(cut.endsWith('…')).toBe(true);
  expect(clip('Pricing', 60)).toBe('Pricing');
  expect(titleSize('Pricing')).toBeGreaterThan(titleSize(long));
});
