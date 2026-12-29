declare const __APP_VERSION__: string;

/** 应用版本号单一来源：构建/测试时由 vite.config.ts 从 package.json 的 version 注入，界面不硬编码版本 */
export const APP_VERSION = __APP_VERSION__;
export const APP_VERSION_LABEL = `Read I.N.G v${APP_VERSION}`;
