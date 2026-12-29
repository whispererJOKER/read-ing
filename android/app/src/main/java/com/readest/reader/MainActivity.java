package com.readest.reader;

import android.os.Bundle;
import android.view.ActionMode;
import android.view.KeyEvent;
import android.view.Menu;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * Readest Android 主 Activity。
 *
 * 音量键翻页（仅阅读器路由生效）：
 *  - 在阅读器路由（WebView URL 含 "#/read/"）下拦截音量键，不再调整系统音量；
 *  - 音量下键（KEYCODE_VOLUME_DOWN）→ 向页面派发 readest:volume-key { direction: 'next' }；
 *  - 音量上键（KEYCODE_VOLUME_UP）  → 向页面派发 readest:volume-key { direction: 'prev' }；
 *  - 仅处理首次按下（repeatCount == 0），长按自动重复与 ACTION_UP 一并消费但不重复翻页；
 *  - 非阅读器路由或 WebView/URL 尚不可用时交回系统（super.dispatchKeyEvent），保留音量调节。
 *
 * JS 侧事件契约（由 ReaderPage 监听）：
 *   window.addEventListener('readest:volume-key', (e) => { e.detail.direction === 'next' | 'prev' })
 */
public class MainActivity extends BridgeActivity {

    private static final String READER_ROUTE_MARKER = "#/read/";
    private static final String JS_VOLUME_NEXT =
        "window.dispatchEvent(new CustomEvent('readest:volume-key',{detail:{direction:'next'}}))";
    private static final String JS_VOLUME_PREV =
        "window.dispatchEvent(new CustomEvent('readest:volume-key',{detail:{direction:'prev'}}))";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeTtsPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event != null) {
            int keyCode = event.getKeyCode();
            if (keyCode == KeyEvent.KEYCODE_VOLUME_DOWN || keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
                Bridge bridge = getBridge();
                WebView webView = bridge != null ? bridge.getWebView() : null;
                String url = webView != null ? webView.getUrl() : null;

                if (webView != null && url != null && url.contains(READER_ROUTE_MARKER)) {
                    // 只在阅读器路由消费音量键；ACTION_DOWN 的首次按下触发一次翻页。
                    if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                        String script = keyCode == KeyEvent.KEYCODE_VOLUME_DOWN ? JS_VOLUME_NEXT : JS_VOLUME_PREV;
                        webView.evaluateJavascript(script, null);
                    }
                    // ACTION_DOWN（含长按 repeat）与 ACTION_UP 都吃掉，避免系统音量条/提示音。
                    return true;
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    /**
     * 阅读器内长按/拖选文本时，Android WebView 会启动系统文本选择 ActionMode（复制/分享/全选），
     * 与页内选区浮层（高亮/笔记/复制/生词/翻译）重叠。这里仅在阅读器路由清空该原生菜单项并保留
     * WebView 的文本选择本身；复制由选区浮层「复制」按钮显式触发。非阅读器页面不干预系统菜单。
     */
    @Override
    public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        if (mode == null) return;
        Bridge bridge = getBridge();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        String url = webView != null ? webView.getUrl() : null;
        if (url != null && url.contains(READER_ROUTE_MARKER)) {
            Menu menu = mode.getMenu();
            if (menu != null) {
                menu.clear();
                mode.invalidate();
            }
        }
    }
}
