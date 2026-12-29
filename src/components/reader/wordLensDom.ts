import type { EnglishLevel } from '../../types';
import { lensGloss, lookupWordLens, meetsWordLensLevel } from '../../lib/wordLens';

const SKIP_TAGS = new Set(['A', 'CODE', 'PRE', 'RUBY', 'RT', 'RP', 'SCRIPT', 'STYLE', 'TEXTAREA']);
const WORD_RE = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;

function insideSkipped(node: Node, root: Node): boolean {
  let cur: Node | null = node.parentNode;
  while (cur && cur !== root) {
    if (cur.nodeType === 1 && SKIP_TAGS.has((cur as Element).tagName.toUpperCase())) return true;
    cur = cur.parentNode;
  }
  return false;
}

/** 给英文 HTML 中的目标级别词汇包裹 ruby.word-lens（不匹配 / 禁用 / 失败时原样返回）。 */
export function annotateEnglishHtml(html: string, level: EnglishLevel, enabled: boolean): string {
  if (!enabled || !html || typeof DOMParser === 'undefined') return html;

  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(
      `<!doctype html><html><body><div data-word-lens-root>${html}</div></body></html>`,
      'text/html',
    );
  } catch {
    return html;
  }
  const root = doc.querySelector('[data-word-lens-root]');
  if (!root) return html;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current: Node | null = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }

  let changed = false;
  for (const textNode of textNodes) {
    const value = textNode.nodeValue || '';
    if (!value || !/[A-Za-z]/.test(value) || insideSkipped(textNode, root)) continue;

    WORD_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    let fragment: DocumentFragment | null = null;

    while ((match = WORD_RE.exec(value))) {
      const token = match[0];
      const entry = lookupWordLens(token);
      if (!entry || !meetsWordLensLevel(entry.level, level)) continue;

      if (!fragment) fragment = doc.createDocumentFragment();
      if (match.index > lastIndex) {
        fragment.appendChild(doc.createTextNode(value.slice(lastIndex, match.index)));
      }
      const gloss = lensGloss(entry);
      const ruby = doc.createElement('ruby');
      ruby.className = 'word-lens';
      ruby.setAttribute('role', 'button');
      ruby.setAttribute('tabindex', '0');
      ruby.setAttribute('data-word', entry.word);
      ruby.setAttribute('aria-label', `${entry.word}：${gloss}`);
      ruby.appendChild(doc.createTextNode(token));
      const rt = doc.createElement('rt');
      rt.textContent = gloss;
      ruby.appendChild(rt);
      fragment.appendChild(ruby);
      lastIndex = match.index + token.length;
      changed = true;
    }

    if (fragment) {
      if (lastIndex < value.length) fragment.appendChild(doc.createTextNode(value.slice(lastIndex)));
      textNode.parentNode?.replaceChild(fragment, textNode);
    }
  }

  return changed ? root.innerHTML : html;
}

/** 若事件目标位于 ruby.word-lens（含 rt）内，返回该 ruby 元素 */
export function findWordLensRuby(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof target !== 'object') return null;
  const el = target as HTMLElement;
  if (typeof el.closest !== 'function') return null;
  return el.closest('ruby.word-lens') as HTMLElement | null;
}
