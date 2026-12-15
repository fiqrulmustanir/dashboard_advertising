# Akun khusus Kuponku Performax

Tambahkan dua variabel server (jangan gunakan awalan VITE_):

```dotenv
DASHBOARD_PERFORMAX_USERNAME=performax
DASHBOARD_PERFORMAX_PASSWORD=<password akun baru>
```

Username harus berbeda dari seluruh akun dalam `DASHBOARD_USERS` dan `admin`.
Restart server setelah mengubah .env. Untuk Render/Vercel, isi kedua variabel di pengaturan environment hosting dan deploy ulang; .env lokal tidak ikut diunggah.

Akun ini hanya menampilkan Kuponku Performax, termasuk filter, perbandingan, refresh halaman Performax, dan unduh Excel. API snapshot dashboard dan saldo deposit menolak akun ini dengan HTTP 403. Akun lama tetap memiliki akses penuh.

Sesi kini menyimpan identitas pengguna yang ditandatangani server. Pengguna dengan cookie format lama perlu login ulang sekali. Hak akses dikembalikan oleh GET /api/session saat halaman dimuat ulang.

Hapus/kosongkan DASHBOARD_PERFORMAX_PASSWORD untuk menonaktifkan akun tambahan. Nama pengguna dan password akun lokal tersedia di .env, yang tidak dilacak Git.
