import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource-variable/noto-sans-sc';
import '@fontsource-variable/noto-serif-sc';
import '@fontsource/instrument-serif';
import '@fontsource-variable/lora';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import 'lxgw-wenkai-screen-webfont/lxgwwenkaiscreen.css';
import './styles/index.css';
import App from './App';
import { initNativeShell } from './lib/nativeShell';

// Android 原生壳：注册物理返回键处理（Web/PWA 环境下为空操作）
void initNativeShell();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
