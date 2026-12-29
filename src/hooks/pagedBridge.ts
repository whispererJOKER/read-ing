import type { FrontierResult } from './trackerHelpers';

/** 分页布局与阅读追踪器之间的桥：追踪器在 page 模式下不再依赖容器 scrollTop，而是读取/驱动当前页。 */
export interface PagedMeasure {
  result: FrontierResult;
  /** 当前页进度比例 0..1（末页为 1） */
  ratio: number;
  pageIndex: number;
  pageCount: number;
}

export interface PagedBridge {
  /** 重新测量当前页的阅读前沿与锚点（必要时同步页数） */
  measure(): PagedMeasure;
  /** 跳到包含指定块（块起始位置）的页；当前章找不到该块返回 false */
  goToBlock(blockId: number): boolean;
  goToTop(): void;
  goToBottom(): void;
  goToRatio(ratio: number): void;
  isAtTop(): boolean;
  visibleBlockIds(): number[];
}
