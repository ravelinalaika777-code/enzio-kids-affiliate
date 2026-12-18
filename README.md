# Enzio Kids — Affiliate Hub

Website minimalis untuk mengelola database, sortiran tier, rekap komisi bulanan, tracking sample, dan broadcast grup WhatsApp affiliate Shopee **Enzio Kids**.

## Fitur Utama
- **Ringkasan Q4 2026:** 4 KPI utama, tren GMV bulanan (Kreator Asli vs Partner/Network), alert aksi prioritas, dan top kreator.
- **Database Affiliate:** 33 akun (25 kreator asli + 8 partner/network) lengkap dengan filter cepat (*Kreator Asli, VIP, Hattrick 3 Bln, Cek/Indirect, Network*). Klik baris mana saja untuk menambah/mengedit **No. WA, link video konten, followers, avg views, status, dan catatan**.
- **Rekap & Komisi + Unduh PDF:** Rekap bulanan Okt–Des 2026 (64 catatan exact dari Shopee AMS), rekap per affiliate, tracking pengiriman sample, serta **tombol Unduh PDF** laporan rapi A4 (dengan fallback cetak jika offline).
- **Layar Kunci PIN:** Proteksi privasi ringan (hash SHA-256). PIN awal **`123456`** — bisa diubah atau dinonaktifkan di menu **Pengaturan**.
- **Sinkronisasi Database GitHub Otomatis (`database.json`):** Setiap perubahan langsung tersimpan di `localStorage` dan otomatis di-commit ke `database.json` di GitHub jika Anda memasukkan Fine-Grained Personal Access Token di menu **Pengaturan** (token hanya disimpan di browser lokal Anda, tidak pernah ikut diunggah).
- **Chat & Grup WA:** Generator chat 1-on-1 (siap tempel atau buka WhatsApp langsung) + pengelolaan grup WA (VIP, Umum, Live) & broadcast.
- **Backup & Restore:** Data tersimpan otomatis di `localStorage` browser; bisa unduh/pulihkan lewat file `.json`.

## Cara Deploy ke GitHub Pages
1. Buat repository baru di GitHub (misal `enzio-kids-affiliate`).
2. Upload/push seluruh file di folder ini (`index.html`, `styles.css`, `app.js`, `data.js`, `README.md`).
3. Buka **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `/ (root)` → Save**.
4. Tunggu 1–2 menit, website langsung bisa diakses di `https://<username-github>.github.io/enzio-kids-affiliate/`.

## Menghubungkan Grup WhatsApp
Panduan lengkap tersedia langsung di dalam menu **Pengaturan & Tutorial WA** pada website (mendukung mode **Gratis & Aman** via link grup, maupun mode **Otomatis** via Fonnte / Wablas — token hanya disimpan di browser lokal Anda, tidak pernah diunggah ke GitHub).
