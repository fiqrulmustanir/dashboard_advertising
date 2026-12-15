import { tr } from '../utils/i18n.js';

// SPA fallbacks and login pages may return HTTP 200. Do not pass them to SheetJS.
export async function readXlsxResponse(response, source) {
  if (!response.ok) throw new Error(`${source}: HTTP ${response.status}. ${tr('File Excel tidak tersedia. Untuk deployment, gunakan mode remote dan server API.')}`);
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new Error(`${source}: ${tr('Respons unduhan bukan file XLSX. Periksa mode build, ketersediaan file Excel, dan izin unduh sumber. Halaman HTML tidak dapat dibaca sebagai Excel.')}`);
  }
  return buffer;
}
