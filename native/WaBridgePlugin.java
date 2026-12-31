package com.chatter.app;

import android.Manifest;
import android.app.RemoteInput;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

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

    /* ===== Media WhatsApp dari MediaStore (foto & video tersimpan di HP) =====
       Hanya membaca file media yang path-nya mengandung WhatsApp, dengan izin
       pengguna. Tidak mengakses database chat, tidak mengirim media ke server. */

    private String[] mediaPermissions() {
        if (Build.VERSION.SDK_INT >= 33) {
            return new String[]{Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO};
        }
        return new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
    }

    private boolean mediaGranted() {
        for (String p : mediaPermissions()) {
            if (ContextCompat.checkSelfPermission(getContext(), p) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return true;
    }

    private PluginCall pendingMediaCall;

    @PluginMethod
    public void requestMediaPermission(PluginCall call) {
        if (mediaGranted()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        pendingMediaCall = call;
        ActivityCompat.requestPermissions(getActivity(), mediaPermissions(), 4211);
    }

    @Override
    public void handleRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.handleRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 4211 && pendingMediaCall != null) {
            JSObject ret = new JSObject();
            ret.put("granted", mediaGranted());
            pendingMediaCall.resolve(ret);
            pendingMediaCall = null;
        }
    }

    @PluginMethod
    public void listMedia(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", mediaGranted());
        JSArray items = new JSArray();
        if (mediaGranted()) {
            java.util.List<JSONObject> all = new java.util.ArrayList<>();
            queryMedia(all, MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image");
            queryMedia(all, MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "video");
            all.sort((a, b) -> Long.compare(b.optLong("time"), a.optLong("time")));
            for (int i = 0; i < Math.min(all.size(), 90); i++) items.put(all.get(i));
        }
        ret.put("items", items);
        call.resolve(ret);
    }

    private void queryMedia(java.util.List<JSONObject> out, Uri collection, String type) {
        boolean modern = Build.VERSION.SDK_INT >= 29;
        String pathCol = modern ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA;
        String[] projection = {
                MediaStore.MediaColumns._ID,
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.DATE_ADDED,
                pathCol,
                MediaStore.MediaColumns.DATA
        };
        String selection = pathCol + " LIKE ?";
        String[] args = {"%WhatsApp%"};
        try (Cursor c = getContext().getContentResolver().query(
                collection, projection, selection, args,
                MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            if (c == null) return;
            int idCol = c.getColumnIndexOrThrow(MediaStore.MediaColumns._ID);
            int nameCol = c.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME);
            int dateCol = c.getColumnIndex(MediaStore.MediaColumns.DATE_ADDED);
            int dataCol = c.getColumnIndex(MediaStore.MediaColumns.DATA);
            int count = 0;
            while (c.moveToNext() && count < 60) {
                count++;
                long id = c.getLong(idCol);
                JSONObject item = new JSONObject();
                try {
                    item.put("id", type + "_" + id);
                    item.put("type", type);
                    item.put("name", nameCol >= 0 ? c.getString(nameCol) : "");
                    item.put("time", (dateCol >= 0 ? c.getLong(dateCol) : 0) * 1000L);
                    item.put("uri", ContentUris.withAppendedId(collection, id).toString());
                    item.put("path", dataCol >= 0 && c.getString(dataCol) != null ? c.getString(dataCol) : "");
                } catch (Exception ignored) {}
                out.add(item);
            }
        } catch (Exception ignored) {
        }
    }

    /** Thumbnail (atau gambar lebih besar) sebagai data URI JPEG ringan. */
    @PluginMethod
    public void getMediaThumb(PluginCall call) {
        String uri = call.getString("uri", "");
        int size = call.getInt("size", 256);
        try {
            Bitmap bmp = null;
            Uri parsed = Uri.parse(uri);
            if (Build.VERSION.SDK_INT >= 29) {
                bmp = getContext().getContentResolver().loadThumbnail(parsed, new Size(size, size), null);
            } else {
                bmp = MediaStore.Images.Media.getBitmap(getContext().getContentResolver(), parsed);
                if (bmp != null && (bmp.getWidth() > size || bmp.getHeight() > size)) {
                    float scale = Math.min((float) size / bmp.getWidth(), (float) size / bmp.getHeight());
                    bmp = Bitmap.createScaledBitmap(bmp,
                            Math.max(1, Math.round(bmp.getWidth() * scale)),
                            Math.max(1, Math.round(bmp.getHeight() * scale)), true);
                }
            }
            if (bmp == null) { call.reject("Pratinjau tidak tersedia."); return; }
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 72, out);
            JSObject ret = new JSObject();
            ret.put("data", "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Pratinjau tidak tersedia.");
        }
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
