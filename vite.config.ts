import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

/** 生成 pdfjs/precache.json：列出按需加载的 PDF.js 代码分片，供 Service Worker 安装时预缓存（离线打开 PDF） */
function pdfPrecachePlugin(): Plugin {
  return {
    name: 'read-ing-pdf-precache',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files: string[] = [];
      for (const [fileName, output] of Object.entries(bundle)) {
        if (
          output.type === 'chunk' &&
          typeof output.facadeModuleId === 'string' &&
          /pdfjs-dist[\\/]legacy[\\/]build[\\/]pdf\.mjs$/.test(output.facadeModuleId)
        ) {
          files.push(`../${fileName}`);
        }
      }
      if (files.length) this.emitFile({ type: 'asset', fileName: 'pdfjs/precache.json', source: JSON.stringify({ files }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfPrecachePlugin()],
  // 界面版本号单一来源：构建与测试时从 package.json 的 version 注入
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    // 字体包（离线 CJK 字体分片）与 React 运行时体积较大，属预期
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    testTimeout: 20000,
  },
});
