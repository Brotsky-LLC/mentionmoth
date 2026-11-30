import { describe, expect, test } from 'bun:test';
import { MOTE_POSES } from '../../src/components/mote/poses.generated';
import { MOTE_SCENES } from '../../scripts/mote-scenes.mjs';
import { prefixIds } from '../../src/components/mote/Mote';

const PARTS = ['mote', 'wings', 'wing-left', 'wing-right', 'body', 'feet', 'foot-left', 'foot-right', 'torso', 'ruff', 'head', 'antennae', 'eye-left', 'eye-right', 'mouth', 'arm-left', 'arm-right'];

describe('Mote kit', () => {
  test('all kit and scene poses are present on the same 320×320 grid with every named part', () => {
    expect(Object.keys(MOTE_POSES).sort()).toEqual(['found', 'hello', 'hover', 'sad', 'search', 'sleep', 'think', ...Object.keys(MOTE_SCENES)].sort());
    for (const [name, p] of Object.entries(MOTE_POSES)) {
      expect(p.viewBox).toBe('0 0 320 320');
      for (const part of PARTS) expect(p.inner, `${name} has #${part}`).toContain(`id="${part}"`);
      expect(p.inner).not.toContain('<title'); // the component supplies accessibility
    }
    expect(MOTE_POSES.search.inner).toContain('id="magnifier"');
    expect(MOTE_POSES.found.inner).toContain('id="alert"');
  });
  test('every first-party scene is distinct and keeps its prop in the posed SVG', () => {
    const sceneMarkup = Object.keys(MOTE_SCENES).map((name) => MOTE_POSES[name].inner);
    expect(new Set(sceneMarkup).size).toBe(sceneMarkup.length);
    expect(new Set(sceneMarkup.map((inner) => inner.match(/id="mouth"><path d="([^"]+)"/)?.[1])).size).toBe(sceneMarkup.length);
    expect(new Set(sceneMarkup.map((inner) => inner.match(/id="wing-left" transform="([^"]+)"/)?.[1])).size).toBe(sceneMarkup.length);
    for (const inner of sceneMarkup) {
      expect(inner).toMatch(/^<g id="mote"><g transform="translate\(16 16\) scale\(\.9\) rotate\(-?\d+ 160 160\)">/);
      expect(inner.split('id="scene-prop"')).toHaveLength(2);
      expect(inner).not.toContain('id="magnifier"');
      expect((inner.match(/<g[ >]/g) || []).length).toBe((inner.match(/<\/g>/g) || []).length);
    }
  });
  test('the derived sad pose only changes the face of the hover pose', () => {
    const strip = (x) => x.replace(/<g id="brows">.*?<\/g>/, '').replace(/<g id="mouth">.*?<\/g>/, '');
    expect(strip(MOTE_POSES.sad.inner)).toBe(strip(MOTE_POSES.hover.inner));
    expect(MOTE_POSES.sad.inner).toContain('id="brows"');
    expect(MOTE_POSES.sad.inner).not.toContain('M151 165Q159 173 168 164'); // the smile
  });
  test('brand palette is untouched: lilac and violet upper wings, mint lower wings', () => {
    for (const p of Object.values(MOTE_POSES)) {
      expect(p.inner).toContain('#B6A3FF');
      expect(p.inner).toContain('#79E5DB');
    }
  });
  test('prefixIds makes ids unique per instance and keeps the part name for styling', () => {
    const out = prefixIds(MOTE_POSES.hello.inner, 'm1');
    expect(out).toContain('id="m1-wings" data-part="wings"');
    expect(out).not.toMatch(/\bid="(?!m1-)/);
    const two = prefixIds('<g id="a"><use href="#a"/><path fill="url(#a)"/></g>', 'x');
    expect(two).toBe('<g id="x-a" data-part="a"><use href="#x-a"/><path fill="url(#x-a)"/></g>');
  });
});
