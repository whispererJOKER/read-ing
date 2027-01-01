import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { APP_VERSION, APP_VERSION_LABEL } from '../src/lib/version';

const root = process.cwd();

describe('version · 应用版本号单一来源', () => {
  it('注入版本与 package.json 一致，当前发布版本为 1.10.0', () => {
    expect(pkg.version).toBe('1.10.0');
    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_VERSION_LABEL).toBe('Read I.N.G v1.10.0');
  });

  it('侧栏与设置页使用统一版本模块，不再硬编码版本号', () => {
    const layout = fs.readFileSync(path.join(root, 'src', 'components', 'Layout.tsx'), 'utf8');
    const settings = fs.readFileSync(path.join(root, 'src', 'pages', 'SettingsPage.tsx'), 'utf8');
    expect(layout).toContain("import { APP_VERSION_LABEL } from '../lib/version'");
    expect(layout).toContain('<p className="sidebar-version">{APP_VERSION_LABEL} · 读懂每一页</p>');
    expect(settings).toContain("import { APP_VERSION, APP_VERSION_LABEL } from '../lib/version'");
    expect(settings).toContain('<span className="badge badge-accent">v{APP_VERSION}</span>');
    expect(settings).toContain('<span>{APP_VERSION_LABEL}</span>');
    for (const [name, source] of [
      ['Layout.tsx', layout],
      ['SettingsPage.tsx', settings],
    ] as const) {
      expect(source, `${name} 不应再硬编码版本号`).not.toMatch(/v\d+\.\d+\.\d+/);
      expect(source, `${name} 不应再硬编码带版本的品牌文字`).not.toMatch(/Read I\.N\.G v\d/);
    }
  });

  it('Android versionName 同样读取根 package.json（与 Web 注入同源）', () => {
    const gradle = fs.readFileSync(path.join(root, 'android', 'app', 'build.gradle'), 'utf8');
    expect(gradle).toContain("rootProject.file('../package.json')");
    expect(gradle).toContain('versionName appVersionName');
    expect(gradle).not.toMatch(/versionName\s+["']\d+\.\d+\.\d+["']/);
    expect(gradle).toContain('versionCode 14');
    expect(gradle).toContain('versionName appVersionName');
  });

  it('Service Worker 缓存版本与 package.json 同步', () => {
    const sw = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
    expect(sw).toContain(`const SW_VERSION = 'v${pkg.version}';`);
  });
});
