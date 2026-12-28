import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.readest.reader',
  appName: 'Read I.N.G',
  webDir: 'dist',
  backgroundColor: '#F3EEE4',
  android: {
    backgroundColor: '#F3EEE4',
    // 允许 WebView 从本地 https://localhost 访问用户自配的 http 接口（Ollama / 本地 mock / 自建服务）
    allowMixedContent: true,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    // 与 Android 15 edge-to-edge 配合，由 WebView 自行处理安全区（CSS env(safe-area-inset-*)）
    adjustMarginsForEdgeToEdge: 'force',
  },
  server: {
    // 始终加载打包在 APK 内的本地 dist，不指向远程服务器
    androidScheme: 'https',
  },
};

export default config;
