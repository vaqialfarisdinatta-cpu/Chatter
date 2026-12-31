package com.chatter.app;

import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Penyimpanan lokal jembatan notifikasi WhatsApp.
 * Isi notifikasi hanya disimpan di perangkat ini, tidak dikirim ke server mana pun.
 */
public class WaStore {
    private static final String PREFS = "wa_bridge";
    private static final String KEY_MESSAGES = "messages";
    private static final int MAX_MESSAGES = 600;

    public static class ReplyTarget {
        public final PendingIntent intent;
        public final RemoteInput[] remoteInputs;
        public final String resultKey;

        public ReplyTarget(PendingIntent intent, RemoteInput[] remoteInputs, String resultKey) {
            this.intent = intent;
            this.remoteInputs = remoteInputs;
            this.resultKey = resultKey;
        }
    }

    // Aksi balas dari notifikasi terakhir per percakapan. Hanya hidup selama proses app
    // berjalan (layanan pendengar notifikasi menjaga proses tetap hidup); setelah
    // perangkat menyala ulang, perlu notifikasi baru agar bisa membalas lagi.
    private static final Map<String, ReplyTarget> REPLY_TARGETS = new HashMap<>();

    public static synchronized void setReplyTarget(String convId, ReplyTarget target) {
        REPLY_TARGETS.put(convId, target);
    }

    public static synchronized ReplyTarget getReplyTarget(String convId) {
        return REPLY_TARGETS.get(convId);
    }

    public static synchronized boolean hasReplyTarget(String convId) {
        return REPLY_TARGETS.containsKey(convId);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static synchronized JSONArray loadMessages(Context ctx) {
        try {
            return new JSONArray(prefs(ctx).getString(KEY_MESSAGES, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static synchronized void saveMessages(Context ctx, JSONArray arr) {
        prefs(ctx).edit().putString(KEY_MESSAGES, arr.toString()).apply();
    }

    /** Tambah pesan masuk; kembalikan false bila duplikat notifikasi yang sama. */
    public static synchronized boolean addIncoming(Context ctx, String convId, String title,
                                                   String sender, String text, long time) {
        return addIncoming(ctx, convId, title, sender, text, time, "");
    }

    public static synchronized boolean addIncoming(Context ctx, String convId, String title,
                                                   String sender, String text, long time, String image) {
        JSONArray arr = loadMessages(ctx);
        for (int i = arr.length() - 1; i >= 0; i--) {
            JSONObject m = arr.optJSONObject(i);
            if (m == null || m.optBoolean("outgoing")) continue;
            if (!convId.equals(m.optString("convId"))) continue;
            if (text.equals(m.optString("text")) && sender.equals(m.optString("sender"))
                    && Math.abs(time - m.optLong("time")) < 10000) {
                return false;
            }
            break;
        }
        JSONObject m = new JSONObject();
        try {
            m.put("id", time + "_" + Math.abs((convId + text).hashCode()));
            m.put("convId", convId);
            m.put("title", title);
            m.put("sender", sender);
            m.put("text", text);
            m.put("time", time);
            m.put("outgoing", false);
            m.put("read", false);
            if (image != null && !image.isEmpty()) m.put("image", image);
        } catch (JSONException ignored) {
        }
        arr.put(m);
        trim(arr);
        saveMessages(ctx, arr);
        return true;
    }

    public static synchronized void addOutgoing(Context ctx, String convId, String title, String text) {
        JSONArray arr = loadMessages(ctx);
        long time = System.currentTimeMillis();
        JSONObject m = new JSONObject();
        try {
            m.put("id", time + "_out");
            m.put("convId", convId);
            m.put("title", title);
            m.put("sender", "");
            m.put("text", text);
            m.put("time", time);
            m.put("outgoing", true);
            m.put("read", true);
        } catch (JSONException ignored) {
        }
        arr.put(m);
        trim(arr);
        saveMessages(ctx, arr);
    }

    public static synchronized void markRead(Context ctx, String convId) {
        JSONArray arr = loadMessages(ctx);
        boolean changed = false;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject m = arr.optJSONObject(i);
            if (m != null && convId.equals(m.optString("convId")) && !m.optBoolean("read")) {
                try { m.put("read", true); } catch (JSONException ignored) {}
                changed = true;
            }
        }
        if (changed) saveMessages(ctx, arr);
    }

    private static void trim(JSONArray arr) {
        while (arr.length() > MAX_MESSAGES) arr.remove(0);
    }
}
