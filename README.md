# Chatter

Aplikasi pesan Android ringan dengan tampilan liquid glass, keyboard in-app,
tema yang bisa dikustomisasi, dan server Supabase (Auth Google, pesan realtime,
status dibaca, presence online/mengetik, penyimpanan foto & voice note).

APK terbaru: unduh `Chatter.apk` dari release **apk-latest** di repo ini.
APK dibangun otomatis oleh GitHub Actions setiap push ke branch `main`.

## Menyiapkan server Supabase (sekali saja)

1. Buka [supabase.com](https://supabase.com) → masuk → buka project kamu
   (mis. **NEXUS**) atau buat project baru. Kalau project ter-pause, klik **Restore**.
2. **SQL Editor** → tempel seluruh isi [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
   Ini membuat tabel, Row Level Security, realtime, dan bucket `media`.
3. **Authentication → Providers → Google** → aktifkan.
   - Buat OAuth Client ID di [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
     (tipe *Web application*).
   - Authorized redirect URI: `https://PROJECT-REF.supabase.co/auth/v1/callback`
     (Supabase menampilkan alamat persisnya di halaman provider Google).
   - Tempel Client ID + Client Secret ke Supabase, lalu Save.
4. **Authentication → URL Configuration → Redirect URLs**, tambahkan:
   - `chatter://auth-callback`
5. **Settings → API**: salin **Project URL** dan **anon public key**.
   - Cara termudah: buka aplikasi Chatter → **Pengaturan server** → tempel keduanya → Simpan.
   - Atau untuk build otomatis: GitHub repo → Settings → Secrets and variables →
     Actions → **Variables** → tambahkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`,
     lalu jalankan ulang workflow *Build APK*.
   - Anon key aman berada di aplikasi karena Row Level Security aktif.
     **Jangan pernah** menaruh `service_role` key di aplikasi atau repo.

Setelah itu, dua HP yang install APK dan masuk dengan akun Google berbeda bisa
saling menambah kontak lewat username dan berkirim pesan secara realtime.

Login nomor HP belum diaktifkan karena kode SMS berbayar per pesan; tombolnya
sudah tersedia di layar masuk untuk tahap berikutnya.

## WhatsApp di Chatter (jembatan notifikasi)

Menu **WhatsApp** di tab Chat (atau Pengaturan) membalas pesan WhatsApp asli
dari tampilan Chatter, tanpa barcode: Chatter membaca notifikasi WhatsApp
yang masuk di HP (izin akses notifikasi) dan membalas lewat aksi balas cepat
notifikasinya, jadi terkirim dari nomor WhatsApp aslimu. Batasnya: hanya pesan
yang muncul sebagai notifikasi (bukan riwayat lama), thumbnail foto dari
pratinjau notifikasi bila ada, tidak bisa memulai chat baru, dan membalas perlu
notifikasi WhatsApp terbaru yang punya aksi balas. Isi notifikasi hanya
disimpan lokal di HP, tidak dikirim ke server mana pun.

Tab **Media** di bagian WhatsApp menampilkan foto & video WhatsApp terbaru yang
tersimpan di HP (dibaca dari MediaStore dengan izin foto/video pengguna; tanpa
izin itu pesan teks tetap berfungsi). Media yang belum terunduh di WhatsApp
atau disembunyikan dari galeri mungkin tidak muncul. Database chat WhatsApp
tidak diakses dan media tidak dikirim ke server.

## Pengembangan lokal

```bash
npm install
cp .env.example .env   # isi Project URL + anon key
npm run dev            # web
npm run build          # build produksi ke dist/
npx cap add android    # sekali saja
python3 scripts/patch-android.py
npx cap sync android
cd android && ./gradlew assembleDebug
```

## Struktur

- `src/main.js` — seluruh aplikasi (login, chat, kontak, profil, keyboard, tema)
- `src/style.css` — tampilan liquid glass, responsif mengikuti layar + safe-area
- `native/` — kode Android jembatan notifikasi WhatsApp (disuntikkan `scripts/patch-android.py`)
- `supabase/schema.sql` — skema database, RLS, realtime, storage
- `.github/workflows/build-apk.yml` — build APK + terbit ke release `apk-latest`
