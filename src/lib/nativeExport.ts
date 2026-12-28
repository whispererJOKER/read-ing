// 原生（Capacitor Android WebView）与浏览器通用的“把 Blob 交给用户”导出能力。
//
// - 浏览器 / PWA：沿用 <a download> + ObjectURL 触发下载，返回 'downloaded'。
// - 原生 App：把内容写入应用 Cache 目录，再通过系统分享面板（Share）让用户
//   保存到“文件”、网盘或发送给其它应用；用户取消分享面板返回 'cancelled'（不抛错）。
//
// UI 侧接入方式见 docs/android.md（当前 UI Agent 待接入）：
//   const result = await saveBlobForUser(blob, filename);
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type SaveBlobResult = 'shared' | 'downloaded' | 'cancelled';

const REVOKE_DELAY_MS = 4000;
const SHARE_DIALOG_TITLE = '导出 Read I.N.G 数据';
const DEFAULT_FILENAME = 'read-ing-export.json';
const TEXT_EXTENSIONS = /\.(json|txt|md|markdown|csv|tsv|xml|html?|log|ya?ml)$/i;

/** 浏览器环境：ObjectURL + <a download>，4 秒后回收 ObjectURL。 */
function downloadInBrowser(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, REVOKE_DELAY_MS);
}

/** 只保留安全文件名（去掉路径分隔符、控制字符与 Windows/Android 非法字符）。 */
function sanitizeFilename(filename: string): string {
  const base = String(filename ?? '')
    .split(/[\\/]/)
    .pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').replace(/^\.+/, '').trim();
  return cleaned || DEFAULT_FILENAME;
}

function readBlobAsText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('读取导出内容失败'));
    reader.readAsText(blob);
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('读取导出内容失败'));
    reader.readAsDataURL(blob);
  });
}

/** JSON / 文本类数据以 UTF-8 文本写入；未知二进制才退回 base64。 */
function isTextLikeBlob(blob: Blob, filename: string): boolean {
  const type = (blob.type || '').toLowerCase();
  if (
    type.startsWith('text/') ||
    type.includes('json') ||
    type.includes('xml') ||
    type.includes('javascript') ||
    type.includes('ecmascript') ||
    type.includes('csv')
  ) {
    return true;
  }
  if (!type || type === 'application/octet-stream') {
    return TEXT_EXTENSIONS.test(filename);
  }
  return false;
}

/** Share 取消（Android 原生 reject "Share canceled" / AbortError / 用户 dismiss）不算错误。 */
function isShareCancellation(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const e = error as { name?: unknown; message?: unknown; code?: unknown; errorMessage?: unknown };
    if (e.name === 'AbortError') return true;
    const haystack = `${String(e.name ?? '')} ${String(e.message ?? '')} ${String(e.code ?? '')} ${String(e.errorMessage ?? '')}`;
    return /cancel|abort|dismiss/i.test(haystack);
  }
  return /cancel|abort|dismiss/i.test(String(error));
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return '未知错误';
}

/**
 * 把 Blob 保存给用户：
 * - 浏览器：触发下载，返回 'downloaded'；
 * - 原生 App：写入 Cache → 系统分享/保存面板；完成返回 'shared'，取消返回 'cancelled'；
 *   其它失败抛出可读中文 Error（不做静默吞错）。
 */
export async function saveBlobForUser(
  blob: Blob,
  filename: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (!Capacitor.isNativePlatform()) {
    downloadInBrowser(blob, filename);
    return 'downloaded';
  }

  const safeName = sanitizeFilename(filename);

  // 1) 写入应用 Cache 目录（FileProvider 的 cache-path 已覆盖该目录，可供 Share 读取）
  try {
    if (isTextLikeBlob(blob, safeName)) {
      const text = await readBlobAsText(blob);
      await Filesystem.writeFile({
        path: safeName,
        data: text,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } else {
      const dataUrl = await readBlobAsDataUrl(blob);
      const comma = dataUrl.indexOf(',');
      const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
      await Filesystem.writeFile({
        path: safeName,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
    }
  } catch (error) {
    throw new Error(`导出失败：无法将文件写入应用缓存（${describeError(error)}）`);
  }

  // 2) 解析 file:// URI
  let fileUri: string;
  try {
    const result = await Filesystem.getUri({ path: safeName, directory: Directory.Cache });
    fileUri = result?.uri ?? '';
    if (!fileUri) throw new Error('未返回文件地址');
  } catch (error) {
    throw new Error(`导出失败：无法获取导出文件地址（${describeError(error)}）`);
  }

  // 3) 打开系统分享 / 保存面板
  try {
    await Share.share({
      title: safeName,
      url: fileUri,
      dialogTitle: SHARE_DIALOG_TITLE,
    });
    return 'shared';
  } catch (error) {
    if (isShareCancellation(error)) return 'cancelled';
    throw new Error(`导出失败：无法打开系统分享面板（${describeError(error)}）`);
  }
}
