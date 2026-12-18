# Lofi Station

Radio lofi, timer Pomodoro, suara ambience, dinding catatan, dan toko demo. Semuanya statis (HTML + CSS + JS biasa), tanpa build step, dan semua suara dibuat langsung di browser lewat Web Audio API.

## Halaman

| File | Isi |
|---|---|
| `index.html` | Live Radio, playlist, Pomodoro, ambience, quick note |
| `timer.html` | Timer fokus besar, daftar tugas, suara kereta/hujan |
| `room.html` | Cozy Room: mixer ambience + tombol lampu |
| `community.html` | Dinding catatan (tersimpan di perangkat sendiri) |
| `store.html` | Toko demo dengan keranjang (tanpa pembayaran sungguhan) |

## Jalankan lokal

Cukup buka `index.html` di browser. Kalau mau lewat server lokal:

```bash
python3 -m http.server 8000
# lalu buka http://localhost:8000
```

## Deploy ke GitHub Pages

1. Buat repository baru di GitHub, lalu upload **isi** folder ini (bukan folder pembungkusnya) sehingga `index.html` berada di root repo.
2. Buka **Settings → Pages**.
3. Di **Build and deployment**, pilih **Source: Deploy from a branch**, branch **main**, folder **/ (root)**, lalu **Save**.
4. Tunggu 1 sampai 2 menit. Situs hidup di `https://<username>.github.io/<nama-repo>/`.

Semua path di proyek ini relatif, jadi tetap jalan di subfolder `/<nama-repo>/`.

## Catatan teknis

- Data (catatan, tugas, keranjang, volume, ambience, jumlah sesi) disimpan di `localStorage` dengan awalan `lofi.` agar tidak bentrok dengan proyek lain di `username.github.io`.
- Browser memblokir audio sebelum ada interaksi. Ambience tersimpan akan menyala lagi pada klik/tap/tombol pertama di halaman.
- Timer Pomodoro berbasis waktu (`Date.now()`), jadi tetap akurat saat tab di background dan tetap berjalan saat pindah halaman.
- Angka "listeners online" hanya hiasan (acak), bukan data nyata.
- Font memakai Google Fonts. Tanpa internet, tampilan jatuh ke font sistem.
