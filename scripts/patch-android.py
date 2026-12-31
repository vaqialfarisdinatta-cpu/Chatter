#!/usr/bin/env python3
"""Suntikkan ke proyek Android hasil `cap add android`:
1. intent-filter deep link chatter://auth-callback,
2. layanan pendengar notifikasi WhatsApp + plugin jembatannya (folder native/),
3. pendaftaran plugin di MainActivity.
Idempoten: aman dijalankan berkali-kali."""
import pathlib, shutil, sys

root = pathlib.Path(".")
manifest = root / "android/app/src/main/AndroidManifest.xml"
java_dir = root / "android/app/src/main/java/com/chatter/app"
xml = manifest.read_text()

# 1) Deep link login.
if "auth-callback" not in xml:
    intent = """
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="chatter" android:host="auth-callback" />
            </intent-filter>
"""
    idx = xml.find("</activity>")
    if idx == -1:
        sys.exit("AndroidManifest tidak dikenali")
    xml = xml[:idx] + intent + xml[idx:]
    print("deep link chatter://auth-callback ditambahkan")

# 2) Layanan pendengar notifikasi.
if "WaNotificationListener" not in xml:
    service = """
        <service
            android:name=".WaNotificationListener"
            android:label="Chatter WhatsApp"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
            android:exported="true">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>
"""
    idx = xml.rfind("</application>")
    if idx == -1:
        sys.exit("AndroidManifest tidak dikenali")
    xml = xml[:idx] + service + xml[idx:]
    print("layanan pendengar notifikasi WhatsApp ditambahkan")

# 2b) Izin membaca foto & video WhatsApp dari penyimpanan (galeri media).
if "READ_MEDIA_IMAGES" not in xml:
    perms = """
    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />
    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
"""
    idx = xml.find("<application")
    if idx == -1:
        sys.exit("AndroidManifest tidak dikenali")
    xml = xml[:idx] + perms.strip() + "\n    " + xml[idx:]
    print("izin foto/video ditambahkan")

manifest.write_text(xml)

# 3) Salin kode native jembatan WhatsApp.
native_dir = root / "native"
java_dir.mkdir(parents=True, exist_ok=True)
for src in sorted(native_dir.glob("*.java")):
    shutil.copyfile(src, java_dir / src.name)
    print("native:", src.name)

# 4) MainActivity mendaftarkan plugin jembatan.
main_activity = java_dir / "MainActivity.java"
content = """package com.chatter.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WaBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
"""
if not main_activity.exists() or main_activity.read_text() != content:
    main_activity.write_text(content)
    print("MainActivity mendaftarkan WaBridgePlugin")

print("patch android selesai")
