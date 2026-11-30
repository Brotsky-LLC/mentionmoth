import { createElement, Fragment, type ReactNode } from 'react';
import { marked, type Token, type Tokens } from 'marked';

function publicLink(href: string) {
  try {
    const url = new URL(href);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function renderTokens(tokens: Token[] = []): ReactNode {
  return tokens.map((token, i) => {
    switch (token.type) {
      case 'paragraph': return <p key={i}>{renderTokens(token.tokens)}</p>;
      case 'text': return <Fragment key={i}>{token.tokens ? renderTokens(token.tokens) : token.text}</Fragment>;
      case 'escape': return <Fragment key={i}>{token.text}</Fragment>;
      case 'strong': return <strong key={i}>{renderTokens(token.tokens)}</strong>;
      case 'em': return <em key={i}>{renderTokens(token.tokens)}</em>;
      case 'del': return <del key={i}>{renderTokens(token.tokens)}</del>;
      case 'heading': return createElement(`h${Math.min(6, token.depth + 1)}`, { key: i }, renderTokens(token.tokens));
      case 'blockquote': return <blockquote key={i}>{renderTokens(token.tokens)}</blockquote>;
      case 'code': return <pre key={i}><code>{token.text}</code></pre>;
      case 'codespan': return <code key={i}>{token.text}</code>;
      case 'br': return <br key={i} />;
      case 'hr': return <hr key={i} />;
      case 'list': {
        const children = (token.items as Tokens.ListItem[]).map((item, j) =>
          <li key={j}>{item.task && (item.checked ? '[x] ' : '[ ] ')}{renderTokens(item.tokens)}</li>);
        return token.ordered ? <ol key={i} start={Number(token.start) || 1}>{children}</ol> : <ul key={i}>{children}</ul>;
      }
      case 'table': {
        const table = token as Tokens.Table;
        return <div key={i} className="overflow-x-auto"><table>
          <thead><tr>{table.header.map((cell, c) => <th scope="col" key={c}>{renderTokens(cell.tokens)}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{renderTokens(cell.tokens)}</td>)}</tr>)}</tbody>
        </table></div>;
      }
      case 'link': {
        const url = publicLink(token.href);
        const label = renderTokens(token.tokens);
        return url ? <a key={i} href={url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">{label}</a> : <Fragment key={i}>{label}</Fragment>;
      }
      // React renders these as text: no answer-supplied HTML, images, or embeds.
      case 'html': return <Fragment key={i}>{token.raw}</Fragment>;
      case 'image': return <Fragment key={i}>{token.text || '[Image]'}</Fragment>;
      case 'space':
      case 'def': return null;
      default: return <Fragment key={i}>{token.raw}</Fragment>;
    }
  });
}

// A signed-out viewer can read the snapshot without loading JavaScript or remote answer assets.
export function SharedAnswerBody({ content }: { content: string }) {
  return <div className="prose-answer wrap-anywhere">{renderTokens(marked.lexer(content, { gfm: true, breaks: true }))}</div>;
}
