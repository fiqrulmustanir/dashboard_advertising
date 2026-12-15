import { transformSmsData } from './dataTransformer.js';
import { readWorksheet } from './worksheetHeaders.js';

export function parseSmsWorksheet(worksheet) {
  return transformSmsData(readWorksheet(worksheet, 'Sms', ['date', 'total_hpp', 'total', 'sms_order', 'sms_komersil']));
}
