import { transformMedsosData } from './dataTransformer.js';
import { readWorksheet } from './worksheetHeaders.js';

export function parseMedsosWorksheet(worksheet) {
  return transformMedsosData(readWorksheet(worksheet, 'Medsos', ['date', 'nama_perusahaan', 'total_usage']));
}
