// Only allowlisted diagnostics may cross the child-process/API boundary.
// Raw child output can contain private SharePoint links and must stay private.
export function syncFailureMessage(error) {
  const output = `${error?.stdout || ''}\n${error?.stderr || ''}`;
  const source = output.match(/\[(MAIN|KUPONKU|OUTSTANDING)\][^\r\n]*(?:HTTP \d{3}|EPERM|EACCES|EBUSY|timeout|timed out|aborted)/i)?.[1]?.toUpperCase();
  const suffix = source ? ` (${source})` : '';
  if (/\b(EPERM|EACCES|EBUSY)\b/.test(output)) return `File lokal tidak dapat diganti${suffix}. Tutup file Excel yang sedang terbuka dan periksa izin folder, lalu coba lagi.`;
  if (error?.killed || /TimeoutError|timed out|timeout|aborted due to timeout/i.test(output)) return `Waktu sinkronisasi habis${suffix}. Unduhan atau pengolahan data terlalu lama. Coba lagi.`;
  if (/HTTP (401|403)\b/.test(output)) return `Akses SharePoint ditolak${suffix}. Periksa izin dan tautan unduh sumber.`;
  if (/HTTP 404\b/.test(output)) return `File sumber tidak ditemukan${suffix}. Periksa tautan SharePoint.`;
  if (/heap out of memory|allocation failed/i.test(output)) return 'Memori tidak cukup untuk mengolah workbook. Coba tutup aplikasi lain lalu sinkronkan kembali.';
  if (/Konfigurasi belum diisi:/.test(output)) return 'Konfigurasi URL SharePoint belum lengkap di server.';
  if (/Sheet Report Daily|Kolom wajib Report Daily|Kolom data Report Daily/.test(output)) return 'Struktur workbook Kuponku tidak sesuai. Periksa sheet Report Daily dan kolom wajibnya.';
  return 'Sinkronisasi gagal saat mengunduh, menyimpan, atau mengolah data. Silakan coba lagi.';
}
