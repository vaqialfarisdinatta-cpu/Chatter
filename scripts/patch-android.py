#!/usr/bin/env python3
"""Tambahkan intent-filter deep link chatter://auth-callback ke AndroidManifest."""
import pathlib, sys

path = pathlib.Path("android/app/src/main/AndroidManifest.xml")
xml = path.read_text()
if "chatter" in xml and "auth-callback" in xml:
    print("deep link sudah ada"); sys.exit(0)
intent = """
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="chatter" android:host="auth-callback" />
            </intent-filter>
"""
marker = "</activity>"
idx = xml.find(marker)
if idx == -1:
    sys.exit("AndroidManifest tidak dikenali")
xml = xml[:idx] + intent + xml[idx:]
path.write_text(xml)
print("deep link chatter://auth-callback ditambahkan")
