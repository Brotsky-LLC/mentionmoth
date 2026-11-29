import DOMPurify from 'dompurify';
import { marked } from 'marked';

marked.setOptions({ gfm: true, breaks: false });

export function renderMarkdown(md: string): string {
  const html = marked.parse(md || '', { async: false }) as string;
  const clean = DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'rel'] });
  return clean.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Mirrors the server's flexible matching: "PRLane" also matches "PR Lane", "pr-lane".
export function termPattern(term: string) {
  const t = term.trim();
  const parts = t.split(/[\s\-_]+/).flatMap((p) => p.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)).filter(Boolean);
  const body = parts.length > 1 && !/[./]/.test(t) ? parts.map(esc).join('[\\s\\-_.]?') : esc(t);
  return (/^\w/.test(t) ? '(?<![\\w])' : '') + body + (/\w$/.test(t) ? '(?![\\w])' : '');
}

/** Wrap brand (class b) and competitor (class c) mentions in <mark> inside an element's text nodes. */
export function highlightIn(root: HTMLElement, brand: string[], competitors: string[]) {
  const terms = [...brand.map((t) => [t, 'b'] as const), ...competitors.map((t) => [t, 'c'] as const)]
    .filter(([t]) => t && t.trim().length > 1).sort((a, b) => b[0].length - a[0].length);
  if (!terms.length) return;
  const re = new RegExp(terms.map(([t]) => `(${termPattern(t)})`).join('|'), 'gi');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('mark,code,pre') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const text = node.nodeValue || '';
    re.lastIndex = 0;
    if (!re.test(text)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(re)) {
      const idx = m.index ?? 0;
      if (idx > last) frag.append(text.slice(last, idx));
      const groupIdx = m.slice(1).findIndex((g) => g !== undefined);
      const mark = document.createElement('mark');
      mark.className = terms[groupIdx]?.[1] || 'b';
      mark.textContent = m[0];
      frag.append(mark);
      last = idx + m[0].length;
    }
    frag.append(text.slice(last));
    node.replaceWith(frag);
  }
}

/** True when the text names the brand — e.g. "What is PRLane?" — such questions inflate visibility. */
export function isBranded(text: string, brand: string[]) {
  return brand.some((t) => t && t.trim().length > 1 && new RegExp(termPattern(t), 'i').test(text));
}

/** Word-level diff (LCS) for answer change view (#11). Returns HTML with <ins>/<del>. */
export function wordDiff(a: string, b: string): string {
  const A = (a || '').split(/(\s+)/), B = (b || '').split(/(\s+)/);
  if (A.length * B.length > 4_000_000) return escapeHtml(b);
  const n = A.length, m = B.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, out = '';
  while (i < n && j < m) {
    if (A[i] === B[j]) { out += escapeHtml(A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out += `<del>${escapeHtml(A[i])}</del>`; i++; }
    else { out += `<ins>${escapeHtml(B[j])}</ins>`; j++; }
  }
  while (i < n) out += `<del>${escapeHtml(A[i++])}</del>`;
  while (j < m) out += `<ins>${escapeHtml(B[j++])}</ins>`;
  return out;
}
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
