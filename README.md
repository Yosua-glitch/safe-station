# Lofi Station

Radio lofi, timer Pomodoro, suara ambience, Cozy Room, dinding catatan, dan toko kecil dengan rak interaktif. Situs statis (HTML + CSS + JS biasa), tanpa build step.

## Struktur

| File | Isi |
|---|---|
| `index.html` | Live Radio, daftar lagu (tambah/hapus/reset), Pomodoro, ambience |
| `timer.html` | Timer fokus, daftar tugas, suara kereta/hujan |
| `room.html` | Cozy Room: mixer ambience (6 suara) + lampu |
| `community.html` | Dinding catatan (tersimpan di perangkat sendiri) |
| `store.html` | Toko tanpa harga: pesan barang, muncul di rak, ketuk untuk berinteraksi |
| `credits.html` | Daftar kredit audio, dibuat otomatis dari `audio/credits.csv` |
| `app.js` | Navigasi tanpa reload, Pomodoro, catatan, tugas |
| `audio.js` | Mesin audio: ambience, musik (file lokal, upload, YouTube), efek suara |
| `store.js` | Rak dan interaksi toko |
| `audio/` | `music/`, `ambience/`, `sfx/` dan `credits.csv` |

Suara tidak putus saat pindah halaman karena halaman diganti di tempat (tanpa reload). Tiap halaman tetap punya URL sendiri.

## Menambah file audio

1. Taruh file di folder yang sesuai: `audio/music/` (lagu), `audio/ambience/` (rain.mp3, cafe.mp3, train.mp3, vinyl.mp3, fireplace.mp3, crickets.mp3, dan opsional bird.mp3), `audio/sfx/`.
2. Tambahkan satu baris di `audio/credits.csv` (kolom: `file,title,author,url,license,attribution`).
3. Selesai. Lagu di `audio/music/` yang ada barisnya di `credits.csv` otomatis masuk daftar (di atas lagu YouTube), dan halaman Credits hanya menampilkan file yang benar-benar ada.

Saran: MP3 128 sampai 192 kbps. Ambience 2 sampai 5 menit dan sudah dinormalkan sekitar -26 LUFS (di-crossfade otomatis di titik loop). Pakai lisensi CC0 atau CC-BY, dan jangan menghapus baris kredit untuk file CC-BY (barisnya otomatis dicetak lengkap di halaman Credits).

Prioritas sumber ambience: **rekaman di `audio/ambience/`**, lalu suara sintetis hanya selama file-nya belum ada. Slider **Birdsong** tersembunyi sampai `bird.mp3` ada, karena versi sintetisnya terdengar palsu.

## Lagu: file lokal, upload, YouTube

- **File lokal** (`audio/music/`) tampil paling atas, bekerja offline dan tidak bisa diblokir.
- **Lagu YouTube** diputar dengan player resmi YouTube dan hanya untuk musik. Sesuai aturan YouTube, hanya satu player aktif, selalu terlihat (minimal 200 px), dan tidak ada ambience dari YouTube. Daftar video ada di `YT_TRACKS` pada `audio.js`. Video yang dihapus atau dilarang di-embed otomatis dilewati.
- **Lagu pengunjung**: tombol **+ Add your songs** menerima file audio **dan video** (suaranya yang diputar), maksimal 150 MB per file dan 30 lagu. File disimpan di browser pengunjung (IndexedDB), tidak pernah dikirim ke server. **Reset to default** menghapus semua lagu unggahan, mengembalikan lagu bawaan yang dihapus, dan mengatur ulang volume serta ambience.

## Jalankan lokal

Gunakan server lokal (membuka `index.html` langsung lewat `file://` tidak bisa memuat file audio):

```bash
python3 -m http.server 8000
# buka http://localhost:8000
```

## Deploy ke GitHub Pages

1. Buat repository baru (Public), upload **isi** folder ini sehingga `index.html` ada di root.
2. **Settings, Pages**, pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, lalu Save.
3. Tunggu 1 sampai 2 menit. Situs hidup di `https://<username>.github.io/<nama-repo>/`.

## Catatan teknis

- Data (catatan, tugas, volume, ambience, rak toko, sesi) disimpan di `localStorage` dengan awalan `lofi.`.
- Browser memblokir audio sebelum ada interaksi. Ambience tersimpan menyala lagi pada klik/tap/tombol pertama.
- Pomodoro berbasis waktu (`Date.now()`): akurat di tab background, lanjut saat pindah halaman, dan chime berbunyi di halaman mana pun.
- Angka "listeners online" hanya hiasan (acak).
- Font memakai Google Fonts. Tanpa internet, tampilan jatuh ke font sistem.
