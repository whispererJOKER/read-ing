import type { SelectionAnnotation } from '../../types';
import { buildSelectionDraft, normalizeSelectionRanges, rangesForBlock, type SelectionDraft } from '../../lib/selection';

/** 选区 DOM 层：只在文本节点上做偏移换算与安全包装，不拼接/写入任何 HTML 字符串。 */

const SKIP_ANCESTOR_TAGS = new Set(['RT', 'RP', 'SCRIPT', 'STYLE']);
const SHOW_TEXT = 4;

function isSkippedText(text: Text, root: HTMLElement): boolean {
  let el: HTMLElement | null = text.parentElement;
  while (el) {
    if (SKIP_ANCESTOR_TAGS.has(el.tagName)) return true;
    if (el === root) break;
    el = el.parentElement;
  }
  return false;
}

/** 块内参与偏移计算的文本节点（文档顺序；忽略 ruby 的 rt 注释与脚本/样式） */
export function getSourceTextNodes(root: HTMLElement): Text[] {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const text = current as Text;
    if (!isSkippedText(text, root)) nodes.push(text);
    current = walker.nextNode();
  }
  return nodes;
}

/** 块内源文本（与选区偏移一一对应） */
export function getSourceText(root: HTMLElement): string {
  return getSourceTextNodes(root)
    .map((node) => node.data)
    .join('');
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

/**
 * 把 DOM 边界点 (node, offset) 换算为块内源文本偏移：
 * - Text 节点内：该节点起始偏移 + 局部 offset；
 * - Element 边界（children[offset] 之前）：之前所有源文本长度；
 * - 落在 ruby rt 等被忽略节点内：按该节点在源文本流中的位置计；
 * - 节点在块外：位于块前返回 0，位于块后返回源文本总长。
 */
export function sourceOffsetAtPoint(root: HTMLElement, node: Node, offset: number): number {
  const DOCUMENT_POSITION_FOLLOWING = 4;
  if (node !== root && !root.contains(node)) {
    const total = getSourceText(root).length;
    return root.compareDocumentPosition(node) & DOCUMENT_POSITION_FOLLOWING ? total : 0;
  }
  let result: number | null = null;
  let consumed = 0;
  const visit = (current: Node): void => {
    if (result !== null) return;
    if (current.nodeType === 3) {
      const text = current as Text;
      const skipped = isSkippedText(text, root);
      if (current === node) {
        result = consumed + (skipped ? 0 : clampInt(offset, 0, text.data.length));
        return;
      }
      if (!skipped) consumed += text.data.length;
      return;
    }
    if (current.nodeType === 1 || current.nodeType === 9 || current.nodeType === 11) {
      if (current === node) {
        const children = Array.from(current.childNodes);
        const index = clampInt(offset, 0, children.length);
        for (let i = 0; i < index && result === null; i += 1) visit(children[i]);
        if (result === null) result = consumed;
        return;
      }
      for (const child of Array.from(current.childNodes)) {
        visit(child);
        if (result !== null) return;
      }
      return;
    }
    if (current === node) result = consumed;
  };
  visit(root);
  return result === null ? consumed : result;
}

interface DomBlock {
  blockId: number;
  prose: HTMLElement;
  text: string;
}

function collectDomBlocks(container: HTMLElement, allowedBlockIds?: Set<number>): DomBlock[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-source-block][data-block-id]'));
  const blocks: DomBlock[] = [];
  for (const node of nodes) {
    const blockId = Number(node.dataset.blockId);
    if (!Number.isInteger(blockId) || blockId < 0) continue;
    if (allowedBlockIds && !allowedBlockIds.has(blockId)) continue;
    const prose = node.querySelector<HTMLElement>('.reader-prose') ?? node;
    blocks.push({ blockId, prose, text: getSourceText(prose) });
  }
  return blocks;
}

/**
 * 从真实 Selection Range 提取跨块选区草稿：
 * 按块计算块内源文本偏移，再交给纯函数规范化、裁剪首尾空白并生成 quote / context。
 */
export function extractSelectionDraft(
  container: HTMLElement,
  range: Range,
  allowedBlocks?: Array<{ id: number }>,
): SelectionDraft | null {
  if (!range || range.collapsed) return null;
  const allowed = allowedBlocks ? new Set(allowedBlocks.map((b) => b.id)) : undefined;
  const blocks = collectDomBlocks(container, allowed);
  if (blocks.length === 0) return null;
  const textByBlock = new Map<number, string>();
  for (const block of blocks) textByBlock.set(block.blockId, block.text);
  const raw: Array<{ blockId: number; start: number; end: number }> = [];
  for (const block of blocks) {
    if (block.text.length === 0) continue;
    try {
      if (range.comparePoint(block.prose, 0) === 1) break;
      if (range.comparePoint(block.prose, block.prose.childNodes.length) === -1) continue;
    } catch {
      if (!range.intersectsNode(block.prose)) continue;
    }
    const start = clampInt(sourceOffsetAtPoint(block.prose, range.startContainer, range.startOffset), 0, block.text.length);
    const end = clampInt(sourceOffsetAtPoint(block.prose, range.endContainer, range.endOffset), 0, block.text.length);
    if (end > start) raw.push({ blockId: block.blockId, start, end });
  }
  if (raw.length === 0) return null;
  return buildSelectionDraft(raw, textByBlock);
}

/** 删除旧的选区标记并把文本节点还原（保持文字内容不变） */
export function clearSelectionMarks(root: HTMLElement): void {
  const marks = Array.from(root.querySelectorAll<HTMLElement>('mark.selection-mark[data-selection-mark="1"]'));
  if (marks.length === 0) return;
  const doc = root.ownerDocument;
  for (const mark of marks) {
    const text = mark.textContent ?? '';
    mark.replaceWith(doc.createTextNode(text));
  }
  root.normalize();
}

interface SegmentEvent {
  start: number;
  end: number;
  annotation: SelectionAnnotation;
}

/**
 * 在块内按选区 ranges 渲染高亮标记：
 * - 只创建/移动文本节点与 <mark>，不使用 innerHTML；
 * - 任意重叠/相交的选区在文本节点内按边界切段，每段合并为一个 mark（data-selection-ids 记录全部命中）；
 * - 文字内容与数量不变，偏移在 word-lens / 主题 / 翻页重排后保持稳定。
 */
export function applySelectionMarks(
  root: HTMLElement,
  blockId: number,
  annotations: SelectionAnnotation[] | undefined,
): void {
  clearSelectionMarks(root);
  if (!annotations || annotations.length === 0) return;
  const nodes = getSourceTextNodes(root);
  if (nodes.length === 0) return;
  let total = 0;
  const nodeStarts: number[] = [];
  for (const node of nodes) {
    nodeStarts.push(total);
    total += node.data.length;
  }
  if (total === 0) return;
  const sorted = annotations
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  const eventsByNode: SegmentEvent[][] = nodes.map(() => []);
  let hasAny = false;
  for (const annotation of sorted) {
    for (const range of rangesForBlock(annotation, blockId, total)) {
      const start = range.start;
      const end = range.end;
      for (let i = 0; i < nodes.length; i += 1) {
        const nodeStart = nodeStarts[i];
        const nodeEnd = nodeStart + nodes[i].data.length;
        if (nodeEnd <= start) continue;
        if (nodeStart >= end) break;
        const localStart = Math.max(start, nodeStart) - nodeStart;
        const localEnd = Math.min(end, nodeEnd) - nodeStart;
        if (localEnd > localStart) {
          eventsByNode[i].push({ start: localStart, end: localEnd, annotation });
          hasAny = true;
        }
      }
    }
  }
  if (!hasAny) return;
  const doc = root.ownerDocument;
  for (let i = 0; i < nodes.length; i += 1) {
    const events = eventsByNode[i];
    if (events.length === 0) continue;
    const node = nodes[i];
    const text = node.data;
    const points = new Set<number>([0, text.length]);
    for (const event of events) {
      points.add(Math.max(0, Math.min(text.length, event.start)));
      points.add(Math.max(0, Math.min(text.length, event.end)));
    }
    const sortedPoints = [...points].sort((a, b) => a - b);
    const fragment = doc.createDocumentFragment();
    for (let p = 0; p < sortedPoints.length - 1; p += 1) {
      const from = sortedPoints[p];
      const to = sortedPoints[p + 1];
      if (to <= from) continue;
      const part = text.slice(from, to);
      const active = events.filter((event) => event.start < to && event.end > from).map((event) => event.annotation);
      if (active.length === 0) {
        fragment.appendChild(doc.createTextNode(part));
        continue;
      }
      const mark = doc.createElement('mark');
      mark.className = 'selection-mark';
      mark.setAttribute('data-selection-mark', '1');
      mark.setAttribute('data-selection-id', active[0].id);
      mark.setAttribute('data-selection-ids', active.map((item) => item.id).join(' '));
      mark.setAttribute('data-color', active[0].color);
      if (active.some((item) => !!item.note)) mark.setAttribute('data-has-note', '1');
      mark.textContent = part;
      fragment.appendChild(mark);
    }
    node.replaceWith(fragment);
  }
}

/** 从事件目标向上找选区高亮标记 */
export function findSelectionMark(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof target !== 'object') return null;
  const node = target as Node & { closest?: (selector: string) => Element | null; parentElement?: HTMLElement | null };
  const el: Element | null | undefined =
    typeof node.closest === 'function' ? (node as unknown as Element) : node.parentElement;
  if (!el || typeof el.closest !== 'function') return null;
  return el.closest<HTMLElement>('mark.selection-mark[data-selection-mark="1"]');
}

/** 校验/重算：用于测试与重新编辑时确认锚点块文本仍匹配（不匹配时返回 null） */
export function sliceFromDomBlocks(
  container: HTMLElement,
  ranges: Array<{ blockId: number; start: number; end: number }>,
): string | null {
  const blocks = collectDomBlocks(container);
  const map = new Map(blocks.map((b) => [b.blockId, b.text]));
  const normalized = normalizeSelectionRanges(ranges, map);
  if (normalized.length === 0) return null;
  return normalized.map((r) => (map.get(r.blockId) ?? '').slice(r.start, r.end)).join('\n');
}
