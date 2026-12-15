import { transformWabaData } from './dataTransformer.js';
import { readWorksheet } from './worksheetHeaders.js';

export function parseWabaWorksheet(worksheet) {
  return transformWabaData(readWorksheet(worksheet, 'WABA', ['date', ['nama_perusahaan', 'perusahaan'], 'impression', 'terkirim_sistem', 'total_price']));
}
