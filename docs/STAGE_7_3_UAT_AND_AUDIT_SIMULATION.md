# SENAPHARM Stage 7.3 — UAT & Simulasi Pemeriksaan

Tanggal penyusunan: 27 November 2026  
Lingkup: UPTD Puskesmas Senayang — lingkungan uji terisolasi  
Status: Dokumen skenario dan lembar hasil; pelaksanaan oleh pengguna operasional belum dinyatakan selesai.

## 1. Tujuan dan aturan keselamatan

UAT membuktikan bahwa fungsi aplikasi dapat dipakai oleh peran yang berwenang. Simulasi pemeriksaan membuktikan bahwa sampel transaksi dapat ditelusuri dari dokumen sumber sampai saldo, termasuk koreksi dan selisih.

**Larangan selama UAT**
- Jangan menggunakan transaksi, stok, akun, atau dokumen palsu pada lingkungan operasional.
- Gunakan project Supabase non-produksi, akun uji terpisah, item uji yang jelas diberi awalan `UAT73-`, dan dokumen PDF bertanda `DOKUMEN UJI — BUKAN DOKUMEN RESMI`.
- Jangan unggah dokumen berisi data pasien, NIK, resep pasien, atau data pribadi.
- Jangan melakukan posting pada produksi untuk sekadar membuktikan alur.
- Simulasi pemeriksaan bukan pemeriksaan resmi Inspektorat/BPK dan bukan pernyataan kepatuhan hukum.

## 2. Peran dan ruang lingkup yang perlu diuji

| Peran | Hak yang terlihat dari implementasi saat ini | Uji penerimaan |
|---|---|---|
| Admin | Akses dashboard, penerimaan, pengeluaran, opname; persetujuan penerimaan/opname; pusat audit dan rekonsiliasi | Jalankan semua skenario yang sesuai kewenangan |
| Apoteker | Sama dengan admin untuk fungsi farmasi yang ditandai sebagai approver | Verifikasi penerimaan, posting opname, audit dan reversal |
| Petugas gudang | Membuat/mengelola penerimaan, pengeluaran, input hitung fisik; tidak menyetujui penerimaan atau posting opname | Buktikan tindakan yang diizinkan dan penolakan tindakan approver |
| Viewer | Dapat melihat riwayat opname; tidak dapat menghitung atau posting | Pastikan tombol/aksi tulis tidak tersedia atau ditolak server |

Catatan: matriks ini dirangkum dari pemeriksaan kode modul yang ada. UAT perlu memvalidasi kontrol server/RLS, bukan hanya tampilan tombol. Hak akses untuk setiap modul lain harus diuji terpisah sebelum menyatakan role matrix lengkap.

## 3. Data uji yang disarankan

Buat data berikut hanya di project uji:
- Lokasi: `UAT73-GUDANG-UTAMA`.
- Item: `UAT73-PARACETAMOL-500`, satuan tablet.
- Batch: `UAT73-BATCH-001`, ED minimal 12 bulan dari tanggal uji.
- Dokumen: PDF 1 halaman bertanda jelas DOKUMEN UJI, berisi nomor, tanggal, sumber, item, batch, ED, jumlah 100 tablet.
- Penerimaan fisik: 100 tablet.
- Pengeluaran uji: 10 tablet untuk penerima/tujuan uji yang jelas.
- Hasil opname uji: 88 tablet setelah pengeluaran 10 dan skenario selisih 2 tablet.
- Alasan reversal wajib dicatat bila skenario reversal dijalankan.

Jangan gunakan nama PBF, nomor dokumen, atau tanda tangan nyata tanpa izin. Gunakan label fiktif yang secara eksplisit ditandai sebagai uji.

## 4. Skenario UAT operasional

Status awal setiap skenario: **BELUM DIUJI**. Penguji mengisi PASS / FAIL / BLOCKED, tanggal, akun/peran, bukti, dan catatan.

| ID | Modul / skenario | Langkah inti | Hasil yang diharapkan | Bukti minimum |
|---|---|---|---|---|
| UAT-01 | Login dan profil fasilitas | Login tiap akun uji; periksa profil, fasilitas, role | Akun aktif terikat ke fasilitas dan role yang benar | Screenshot profil tanpa token/rahasia |
| UAT-02 | Pembatasan lintas fasilitas | Akses data fasilitas lain dengan akun fasilitas uji | Tidak dapat membaca/mengubah data fasilitas lain | Hasil penolakan/RLS |
| UAT-03 | Master staging | Import CSV uji, cari item, review, simpan draft | Data masuk staging; tidak otomatis menambah stok | CSV uji dan status review |
| UAT-04 | Saran AI master | Minta saran AI pada item uji | Hanya menjadi draft; manusia tetap memverifikasi | Screenshot saran dan status |
| UAT-05 | Penerimaan dan dokumen | Upload PDF uji; isi nomor/tanggal/sumber; tambah baris | Dokumen tersimpan pada bucket privat dan metadata benar | PDF uji, metadata, hasil upload |
| UAT-06 | AI Vision | Analisis dokumen uji; bandingkan setiap kolom dengan PDF | Hasil hanya preview; koreksi manual dimungkinkan; tidak posting otomatis | PDF, preview, daftar koreksi |
| UAT-07 | Validasi penerimaan | Coba ajukan dengan batch/ED/kuantitas/konfirmasi fisik belum lengkap | Sistem menolak pengajuan | Screenshot pesan validasi |
| UAT-08 | Pengajuan dan persetujuan | Gudang ajukan; apoteker/admin periksa dan setujui | Gudang tidak dapat menyetujui; approver yang berwenang dapat posting | ID receipt, actor, timestamp |
| UAT-09 | Saldo penerimaan | Buka kartu stok dan audit center | Saldo bertambah sesuai jumlah fisik yang disetujui; sumber terhubung ke receipt | Kartu stok dan ledger |
| UAT-10 | Pengeluaran | Gudang pilih lokasi/item/batch, penerima, jumlah 10 | Saldo berkurang 10; tidak bisa melebihi saldo | ID transaksi dan kartu stok |
| UAT-11 | Batas saldo | Coba keluarkan lebih dari saldo tersedia | Database menolak; saldo tidak negatif | Pesan error dan saldo |
| UAT-12 | Stock opname | Buat sesi, verifikasi snapshot, input fisik semua batch | Snapshot dan hitung fisik tercatat; batch yang belum dihitung menghalangi posting | Nomor sesi, snapshot, detail hitung |
| UAT-13 | Selisih opname | Catat fisik 88 ketika sistem 90 | Selisih -2 terlihat dan membutuhkan penjelasan sesuai SOP | Baris selisih dan catatan |
| UAT-14 | Posting opname | Approver posting sesi | Sesi terkunci; adjustment masuk ledger; saldo menjadi 88 | ID sesi, adjustment, saldo |
| UAT-15 | Reversal | Approver membalik transaksi uji dengan alasan | Transaksi asal tetap ada; reversal berpasangan; saldo terhitung ulang | Kedua ID transaksi dan alasan |
| UAT-16 | Reversal ganda | Ulangi reversal transaksi asal yang sama | Ditolak; tidak ada reversal kedua | Pesan penolakan dan ledger |
| UAT-17 | Audit center | Cari transaksi berdasarkan tanggal/item/sumber | Dapat menelusuri aktor, item, batch, lokasi, sumber dan perubahan | Ekspor CSV dan screenshot |
| UAT-18 | Rekonsiliasi dan bukti | Filter periode; buka bukti receipt; ekspor CSV | Data receipt dan opname sesuai sumber; akses lampiran terbatas fasilitas | CSV dan uji akses file |
| UAT-19 | Cetak laporan | Cetak/Simpan PDF laporan audit | Header fasilitas, periode, waktu cetak, tabel, dan blok tanda tangan terbaca | PDF hasil cetak |
| UAT-20 | Viewer/read-only | Login viewer dan coba aksi tulis | Viewer tidak dapat membuat/mengubah/posting | Bukti UI dan penolakan server |

### Kriteria kelulusan UAT
- Semua skenario kritis UAT-01, 02, 05, 07–18, dan 20 harus PASS.
- Tidak boleh ada kebocoran lintas fasilitas, posting oleh role tanpa kewenangan, saldo negatif, penghapusan ledger, atau bukti yang tidak dapat ditelusuri.
- FAIL atau BLOCKED harus memiliki tiket/perbaikan, penanggung jawab, dan rencana uji ulang.
- PASS UI saja tidak cukup jika tidak ada verifikasi sisi database/RLS.

## 5. Simulasi pemeriksaan Inspektorat/BPK (tabletop)

Simulasi ini adalah latihan kesiapan dokumen, bukan pengganti prosedur pemeriksaan resmi.

| Permintaan pemeriksa | Bukti yang disiapkan | Prosedur penelusuran | Red flag yang harus dicari |
|---|---|---|---|
| Daftar persediaan per tanggal | Laporan saldo, kartu stok, daftar batch | Pilih item sampel dan hitung ulang saldo dari transaksi | Saldo laporan berbeda dari ledger |
| Bukti penerimaan | SBBK/dokumen sumber, tanggal, sumber, baris item | Cocokkan nomor dokumen, item, batch, ED, jumlah dokumen dan fisik | Dokumen tidak ada, duplikat, metadata tidak cocok |
| Bukti persetujuan | Status receipt, pemeriksa, waktu, audit event | Pastikan actor approver berwenang dan terjadi sebelum posting | Pengajuan disetujui oleh role yang tidak berwenang |
| Pengeluaran | Tujuan/penerima, tanggal, item, batch, kuantitas | Telusuri dokumen/otorisasi pengeluaran sesuai SOP lokal ke ledger | Penerima/tujuan kosong atau tidak didukung bukti |
| Stock opname | BA/lembar hitung yang ditandatangani, snapshot, hasil fisik | Hitung ulang selisih fisik - sistem; cocokkan adjustment | Hitung tanpa petugas/waktu/catatan atau snapshot berubah |
| Koreksi/reversal | Transaksi asal, reversal, alasan dan persetujuan | Pastikan transaksi asal tidak dihapus dan reversal tidak ganda | Perubahan saldo tanpa reversal/jejak |
| Hak akses | Daftar akun aktif, role, fasilitas, log akses yang tersedia | Bandingkan tugas dengan hak akses; uji akses lintas fasilitas | Akun bersama, role berlebih, akun nonaktif masih akses |
| Dokumen digital | File asli, nama, MIME, ukuran, lokasi privat, metadata | Buka file, cek konsistensi dengan catatan penerimaan | File hilang, tidak dapat dibuka, path lintas fasilitas |
| Rekonsiliasi | CSV/PDF, filter periode, sumber query | Cocokkan jumlah baris dan total dengan layar/ledger | Ekspor tidak sama dengan data aplikasi |
| Keandalan sistem | Backup, restore test, deployment history, incident/change log | Minta bukti uji pemulihan dan perubahan sistem | Tidak ada bukti backup/restore atau perubahan tanpa kontrol |

### Metode sampling latihan
1. Pilih satu penerimaan secara acak dari periode uji.
2. Pilih satu pengeluaran dari penerimaan/batch yang sama.
3. Pilih satu batch dengan selisih opname.
4. Pilih satu transaksi reversal.
5. Minta petugas menjelaskan alur dan menunjukkan bukti tanpa dibimbing pengembang.
6. Pemeriksa melakukan vouching dari laporan ke dokumen dan tracing dari dokumen ke laporan.
7. Catat semua selisih sebagai temuan simulasi, jangan menghapus atau mengubah data untuk membuat hasil terlihat cocok.

### Kertas kerja pemeriksaan
Untuk setiap sampel, isi:
- Kode sampel, periode, lokasi, item, batch.
- Nomor dan tanggal dokumen sumber.
- Jumlah dokumen, jumlah fisik, jumlah masuk ledger.
- Jumlah keluar, saldo menurut hitung ulang, saldo sistem, saldo fisik.
- Nama/role petugas, approver, timestamp, ID audit event.
- Bukti file, status akses, dan hasil verifikasi.
- Kondisi, kriteria/SOP yang menjadi acuan, sebab, dampak/risiko, rekomendasi, tanggapan penanggung jawab, dan status tindak lanjut.

Jangan menyatakan pelanggaran atau kerugian hanya berdasarkan selisih tanpa validasi dokumen, fisik, otorisasi, dan kriteria yang berlaku.

## 6. Daftar bukti minimum untuk paket pemeriksaan

- [ ] SK/penetapan tim pengelola persediaan dan pembagian tugas yang berlaku.
- [ ] SOP penerimaan, penyimpanan, pengeluaran, retur, pemusnahan, dan stock opname yang berlaku.
- [ ] Daftar akun pengguna dan persetujuan pemberian akses.
- [ ] Dokumen sumber penerimaan dan bukti pemeriksaan fisik.
- [ ] Bukti pengeluaran dan penerima/tujuan sesuai SOP.
- [ ] BA stock opname yang disahkan serta penjelasan selisih.
- [ ] Kartu stok dan laporan saldo per tanggal cut-off.
- [ ] Daftar item, satuan, konversi, batch, dan ED yang sudah diverifikasi.
- [ ] Bukti reversal/koreksi beserta alasan dan persetujuannya.
- [ ] Ekspor audit trail, CSV rekonsiliasi, dan PDF yang dicetak.
- [ ] Bukti backup, restore test, dan kontrol perubahan aplikasi.
- [ ] Bukti penanganan temuan dan tindak lanjut.

SENAPHARM hanya menyediakan jejak sistem; keabsahan dokumen, pengesahan, pengendalian fisik, dan kesesuaian terhadap SOP/peraturan tetap menjadi tanggung jawab pejabat/petugas berwenang.

## 7. Lembar hasil UAT

| ID | Penguji / role | Tanggal | Status PASS/FAIL/BLOCKED | ID bukti | Catatan / defect | PIC | Retest |
|---|---|---|---|---|---|---|---|
| UAT-01 s.d. UAT-20 | Diisi penguji | — | BELUM DIUJI | — | — | — | — |

Persetujuan:
- Petugas Gudang: __________________ Tanggal: __________
- Apoteker/Pemeriksa: ______________ Tanggal: __________
- Administrator Sistem: ____________ Tanggal: __________
- Kepala UPTD Puskesmas: ___________ Tanggal: __________

## 8. Gate Stage 7.3

Stage 7.3 belum dapat dinyatakan lulus hanya karena dokumen skenario tersedia atau build sukses. Status LULUS baru dapat ditetapkan setelah:
1. Seluruh skenario kritis dijalankan oleh pengguna dengan akun masing-masing.
2. Bukti nyata dari lingkungan uji disimpan dan direview.
3. Defect kritis ditutup dan diuji ulang.
4. Simulasi sampling dapat dituntaskan oleh pemeriksa internal tanpa bantuan pengembang.
5. Pimpinan menyetujui hasil UAT dan daftar risiko residual.

## 9. Catatan teknis yang harus ditindaklanjuti

- Security Advisor pada 27 November 2026 melaporkan dua fungsi SECURITY DEFINER di schema public yang dapat dieksekusi role authenticated: `admin_list_facility_users()` dan `admin_update_facility_user(uuid,text,boolean)`. Tinjau kebutuhan akses, role guard, dan grant EXECUTE; jangan mengubah sebelum uji regresi.
- Leaked Password Protection Supabase Auth masih disabled; perlu keputusan admin proyek dan pengujian dampak login.
- Pengujian browser untuk upload PDF, pembukaan signed URL, expiry 5 menit, dan akses lintas fasilitas belum selesai.
- Bukti backup dan pemulihan belum diverifikasi dalam Stage 7.3.
- Vercel CI untuk commit terakhir Stage 7.2 sebelumnya sukses; perubahan Stage 7.3 ini harus melewati build/deployment check tersendiri.
