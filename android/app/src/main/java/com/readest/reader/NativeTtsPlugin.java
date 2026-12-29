package com.readest.reader;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

/**
 * Readest 原生系统 TTS 插件（Android TextToSpeech）。
 * JS 侧通过 Capacitor 插件 "NativeTts" 调用：speak({ text, lang, rate, utteranceId }) / stop()，
 * 完成与错误通过 onDone / onError 事件回传；完全离线使用设备系统语音，不访问外部服务。
 */
@CapacitorPlugin(name = "NativeTts")
public class NativeTtsPlugin extends Plugin {

    private TextToSpeech tts;
    private boolean ready = false;
    private boolean initFailed = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private PluginCall pendingCall;
    private String pendingText;
    private String pendingLang;
    private float pendingRate = 1f;
    private String pendingId;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), status -> {
            if (status == TextToSpeech.SUCCESS) {
                ready = true;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        emit("onDone", utteranceId, null, null);
                    }

                    @Override
                    public void onError(String utteranceId) {
                        emit("onError", utteranceId, "failed", "系统语音朗读失败");
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        emit("onError", utteranceId, "failed", "系统语音朗读失败（" + errorCode + "）");
                    }

                    @Override
                    public void onStop(String utteranceId, boolean interrupted) {
                        // 由 pause / stop 主动触发，JS 侧已处理对应状态
                    }
                });
                if (pendingCall != null) {
                    PluginCall call = pendingCall;
                    pendingCall = null;
                    if (runSpeak(pendingId, pendingText, pendingLang, pendingRate)) {
                        call.reject("系统语音朗读启动失败");
                    } else {
                        call.resolve();
                    }
                }
            } else {
                initFailed = true;
                emit("onError", pendingId, "failed", "系统 TTS 初始化失败");
                if (pendingCall != null) {
                    pendingCall.reject("系统 TTS 初始化失败");
                    pendingCall = null;
                }
            }
        });
    }

    private void emit(String event, String utteranceId, String code, String message) {
        mainHandler.post(() -> {
            JSObject data = new JSObject();
            data.put("utteranceId", utteranceId);
            if (code != null) data.put("code", code);
            if (message != null) data.put("message", message);
            notifyListeners(event, data);
        });
    }

    /** @return true 表示启动失败（已发送 onError 事件） */
    private boolean runSpeak(String utteranceId, String text, String lang, float rate) {
        if (tts == null || !ready) {
            emit("onError", utteranceId, "failed", "系统 TTS 尚未就绪");
            return true;
        }
        Locale locale = Locale.forLanguageTag(lang);
        int availability = tts.setLanguage(locale);
        if (availability == TextToSpeech.LANG_MISSING_DATA || availability == TextToSpeech.LANG_NOT_SUPPORTED) {
            emit("onError", utteranceId, "no_voice", "当前设备没有可用的系统语音包");
            return true;
        }
        tts.setSpeechRate(rate);
        Bundle params = new Bundle();
        int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
        if (result == TextToSpeech.ERROR) {
            emit("onError", utteranceId, "failed", "系统语音朗读启动失败");
            return true;
        }
        return false;
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "zh-CN");
        Double rateValue = call.getDouble("rate", 1.0);
        String utteranceId = call.getString("utteranceId", "tts-" + System.currentTimeMillis());
        if (text == null || text.trim().isEmpty()) {
            call.reject("朗读文本为空");
            return;
        }
        float rate = (float) Math.max(0.25, Math.min(3.0, rateValue == null ? 1.0 : rateValue));
        if (initFailed) {
            JSObject data = new JSObject();
            data.put("utteranceId", utteranceId);
            data.put("code", "failed");
            data.put("message", "系统 TTS 初始化失败");
            notifyListeners("onError", data);
            call.resolve();
            return;
        }
        if (!ready) {
            pendingCall = call;
            pendingText = text;
            pendingLang = lang;
            pendingRate = rate;
            pendingId = utteranceId;
            return;
        }
        if (runSpeak(utteranceId, text, lang, rate)) {
            // 失败原因已通过 onError 事件发送，resolve 调用以避免重复报错
            call.resolve();
        } else {
            call.resolve();
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
        }
        ready = false;
    }
}
