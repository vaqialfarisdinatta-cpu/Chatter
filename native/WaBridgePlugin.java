package com.chatter.app;

import android.app.RemoteInput;
import android.content.Intent;
import android.os.Bundle;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

/** Jembatan JS <-> native untuk fitur WhatsApp di Chatter. */
@CapacitorPlugin(name = "WaBridge")
public class WaBridgePlugin extends Plugin {

    private static WaBridgePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    public static void notifyWaMessage(String convId) {
        if (instance == null) return;
        JSObject data = new JSObject();
        data.put("convId", convId);
        instance.notifyListeners("waMessage", data);
    }

    private boolean listenerEnabled() {
        String enabled = Settings.Secure.getString(
                getContext().getContentResolver(), "enabled_notification_listeners");
        return enabled != null && enabled.contains(getContext().getPackageName());
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSONArray messages = WaStore.loadMessages(getContext());
        Map<String, JSONObject> convs = new LinkedHashMap<>();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject m = messages.optJSONObject(i);
            if (m == null) continue;
            String convId = m.optString("convId");
            JSONObject c = convs.get(convId);
            if (c == null) {
                c = new JSONObject();
                try {
                    c.put("id", convId);
                    c.put("title", m.optString("title"));
                    c.put("unread", 0);
                } catch (Exception ignored) {}
                convs.put(convId, c);
            }
            try {
                c.put("title", m.optString("title"));
                c.put("lastText", (m.optBoolean("outgoing") ? "Kamu: " : "") + m.optString("text"));
                c.put("lastTime", m.optLong("time"));
                if (!m.optBoolean("outgoing") && !m.optBoolean("read")) {
                    c.put("unread", c.optInt("unread") + 1);
                }
            } catch (Exception ignored) {}
        }
        JSArray list = new JSArray();
        // Terbaru di atas.
        java.util.List<JSONObject> sorted = new java.util.ArrayList<>(convs.values());
        sorted.sort((a, b) -> Long.compare(b.optLong("lastTime"), a.optLong("lastTime")));
        for (JSONObject c : sorted) {
            try { c.put("canReply", WaStore.hasReplyTarget(c.optString("id"))); } catch (Exception ignored) {}
            list.put(c);
        }
        JSObject ret = new JSObject();
        ret.put("enabled", listenerEnabled());
        ret.put("conversations", list);
        call.resolve(ret);
    }

    @PluginMethod
    public void getMessages(PluginCall call) {
        String convId = call.getString("id", "");
        JSONArray messages = WaStore.loadMessages(getContext());
        JSArray list = new JSArray();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject m = messages.optJSONObject(i);
            if (m != null && convId.equals(m.optString("convId"))) list.put(m);
        }
        JSObject ret = new JSObject();
        ret.put("messages", list);
        ret.put("canReply", WaStore.hasReplyTarget(convId));
        ret.put("enabled", listenerEnabled());
        call.resolve(ret);
    }

    @PluginMethod
    public void reply(PluginCall call) {
        String convId = call.getString("id", "");
        String title = call.getString("title", "");
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Pesan kosong.");
            return;
        }
        WaStore.ReplyTarget target = WaStore.getReplyTarget(convId);
        if (target == null) {
            call.reject("Aksi balas tidak tersedia. Tunggu pesan WhatsApp baru masuk, lalu coba lagi.");
            return;
        }
        try {
            Intent intent = new Intent();
            Bundle results = new Bundle();
            results.putCharSequence(target.resultKey, text.trim());
            RemoteInput.addResultsToIntent(target.remoteInputs, intent, results);
            target.intent.send(getContext(), 0, intent);
            WaStore.addOutgoing(getContext(), convId, title, text.trim());
            WaStore.markRead(getContext(), convId);
            call.resolve();
        } catch (Exception e) {
            call.reject("Balasan gagal terkirim. Coba lagi setelah ada pesan baru masuk.");
        }
    }

    @PluginMethod
    public void markRead(PluginCall call) {
        WaStore.markRead(getContext(), call.getString("id", ""));
        call.resolve();
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Pengaturan akses notifikasi tidak bisa dibuka.");
        }
    }
}
