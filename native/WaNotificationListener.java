package com.chatter.app;

import android.app.Notification;
import android.app.RemoteInput;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.ArrayList;
import java.util.List;

/**
 * Membaca notifikasi WhatsApp saja, menyimpan pesan masuk secara lokal,
 * dan mengingat aksi balas cepatnya agar bisa dibalas dari tampilan Chatter.
 */
public class WaNotificationListener extends NotificationListenerService {

    private static boolean isWhatsApp(String pkg) {
        return "com.whatsapp".equals(pkg) || "com.whatsapp.w4b".equals(pkg);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || !isWhatsApp(sbn.getPackageName())) return;
        Notification n = sbn.getNotification();
        if (n == null) return;
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        if (Notification.CATEGORY_CALL.equals(n.category)) return;

        Bundle extras = n.extras;
        if (extras == null) return;

        String convTitle = str(extras.getCharSequence("android.conversationTitle"));
        String title = str(extras.getCharSequence(Notification.EXTRA_TITLE));
        if (convTitle.isEmpty()) convTitle = title;
        if (convTitle.isEmpty()) return;
        if (convTitle.equals("WhatsApp") || convTitle.equals("WhatsApp Business")) return;

        String convId = sbn.getPackageName() + "|" + convTitle;

        // Ingat aksi balas cepat (RemoteInput) dari notifikasi ini.
        if (n.actions != null) {
            for (Notification.Action action : n.actions) {
                RemoteInput[] inputs = action.getRemoteInputs();
                if (inputs != null && inputs.length > 0 && action.actionIntent != null) {
                    WaStore.setReplyTarget(convId, new WaStore.ReplyTarget(
                            action.actionIntent, inputs, inputs[0].getResultKey()));
                    break;
                }
            }
        }

        // Thumbnail foto hanya dari gambar pratinjau notifikasi (big picture),
        // disimpan lokal ringan. Tidak mengakses folder media WhatsApp.
        String imagePath = savePreviewImage(extras, sbn.getPostTime());

        List<String[]> incoming = extractMessages(extras, convTitle, sbn.getPostTime());
        if (incoming.isEmpty() && !imagePath.isEmpty()) {
            incoming.add(new String[]{convTitle, "Foto", String.valueOf(sbn.getPostTime())});
        }
        boolean added = false;
        for (int i = 0; i < incoming.size(); i++) {
            String[] msg = incoming.get(i);
            String sender = msg[0], text = msg[1];
            long time = Long.parseLong(msg[2]);
            if (text.isEmpty() && imagePath.isEmpty()) continue;
            if (text.isEmpty()) text = "Foto";
            // Gambar pratinjau menempel ke pesan terakhir notifikasi ini.
            String img = (i == incoming.size() - 1) ? imagePath : "";
            if (WaStore.addIncoming(this, convId, convTitle, sender, text, time, img)) added = true;
        }
        if (added) WaBridgePlugin.notifyWaMessage(convId);
    }

    /** Kembalikan daftar [pengirim, teks, waktuMillis]. */
    private List<String[]> extractMessages(Bundle extras, String convTitle, long postTime) {
        List<String[]> out = new ArrayList<>();

        // Gaya MessagingStyle: array bundle berisi text/sender/time.
        Parcelable[] messages = extras.getParcelableArray("android.messages");
        if (messages != null && messages.length > 0) {
            for (Parcelable p : messages) {
                if (!(p instanceof Bundle)) continue;
                Bundle b = (Bundle) p;
                String text = str(b.getCharSequence("text"));
                if (text.isEmpty()) continue;
                String sender = str(b.getCharSequence("sender"));
                long time = b.getLong("time", postTime);
                out.add(new String[]{sender.isEmpty() ? convTitle : sender, text, String.valueOf(time)});
            }
            if (!out.isEmpty()) return out;
        }

        String text = str(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
        if (text.isEmpty()) {
            CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null && lines.length > 0) text = str(lines[lines.length - 1]);
        }
        if (text.isEmpty()) text = str(extras.getCharSequence(Notification.EXTRA_TEXT));
        if (text.isEmpty()) return out;

        // Di grup, teks biasanya "NamaPengirim: isi pesan".
        String sender = convTitle;
        int sep = text.indexOf(": ");
        if (sep > 0 && sep < 60 && !extras.getCharSequence("android.conversationTitle", "").toString().isEmpty()) {
            sender = text.substring(0, sep);
            text = text.substring(sep + 2);
        }
        out.add(new String[]{sender, text, String.valueOf(postTime)});
        return out;
    }

    /** Simpan big picture notifikasi sebagai thumbnail JPEG lokal; "" bila tidak ada. */
    private String savePreviewImage(Bundle extras, long postTime) {
        try {
            Object pic = extras.get(Notification.EXTRA_PICTURE);
            if (!(pic instanceof Bitmap)) return "";
            Bitmap bmp = (Bitmap) pic;
            int max = 512;
            if (bmp.getWidth() > max || bmp.getHeight() > max) {
                float scale = Math.min((float) max / bmp.getWidth(), (float) max / bmp.getHeight());
                bmp = Bitmap.createScaledBitmap(bmp,
                        Math.max(1, Math.round(bmp.getWidth() * scale)),
                        Math.max(1, Math.round(bmp.getHeight() * scale)), true);
            }
            java.io.File dir = new java.io.File(getFilesDir(), "wa_media");
            if (!dir.exists() && !dir.mkdirs()) return "";
            java.io.File file = new java.io.File(dir, "wa_" + postTime + ".jpg");
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 70, out);
            }
            return file.getAbsolutePath();
        } catch (Exception e) {
            return "";
        }
    }

    private static String str(CharSequence cs) {
        return cs == null ? "" : cs.toString().trim();
    }
}
