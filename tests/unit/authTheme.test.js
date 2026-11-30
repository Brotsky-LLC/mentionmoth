const { test, expect } = require('bun:test');
const { readFileSync } = require('node:fs');

const css = readFileSync(new URL('../../app/_auth.css', import.meta.url), 'utf8');
const luminance = (hex) => {
  const channels = hex.slice(1).match(/../g).map((c) => parseInt(c, 16) / 255)
    .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
};
const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

for (const mode of ['light', 'dark']) {
  test(`${mode} auth colors keep form text, inputs and actions readable`, () => {
    const block = mode === 'light' ? css.match(/^\.mm-auth\s*\{([^}]+)\}/m)[1] : css.match(/\.dark \.mm-auth\s*\{([^}]+)\}/)[1];
    const colors = Object.fromEntries([...block.matchAll(/--auth-([\w-]+):\s*(#[\da-f]{3,6});/gi)].map(([, name, color]) =>
      [name, color.length === 4 ? '#' + [...color.slice(1)].map((c) => c + c).join('') : color]));
    for (const [text, surface] of [['text','surface'], ['secondary','surface'], ['accent','surface'], ['text','input'], ['on-accent','accent'], ['danger','surface']]) {
      expect(contrast(colors[text], colors[surface]), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}
