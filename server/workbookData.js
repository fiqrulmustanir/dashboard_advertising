import { readWorksheet } from '../src/services/worksheetHeaders.js';
import * as XLSX from 'xlsx';
import { parseOutstandingWorkbook } from '../src/services/outstandingData.js';
import {
  transformRekapData,
  transformUsageData,
  transformHppData,
  transformKuponkuChannelData,
  transformSummaryKuponkuData,
  transformBelumAdaReportData,
  transformBakCampaignData
} from '../src/services/dataTransformer.js';
import { parseSmsWorksheet } from '../src/services/parseSmsWorksheet.js';
import { parseMedsosWorksheet } from '../src/services/parseMedsosWorksheet.js';
import { parseWabaWorksheet } from '../src/services/parseWabaWorksheet.js';

import { SHEET_NAMES } from '../src/config/googleSheetsConfig.js';
import { parseKuponkuExcel } from '../src/services/parseKuponkuExcel.js';

export function parseMainWorkbook(buffer) {
    const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });

    for (const name of [SHEET_NAMES.REKAP, SHEET_NAMES.HPP, SHEET_NAMES.USAGE, SHEET_NAMES.KUPONKU_CHANNEL, SHEET_NAMES.SMS, SHEET_NAMES.MEDSOS, SHEET_NAMES.WABA]) {
      if (!workbook.Sheets[name]) throw new Error('Sheet wajib tidak ditemukan: ' + name);
    }
    const getSheetData = name => readWorksheet(workbook.Sheets[name], name);
    
    const rekapRaw = getSheetData(SHEET_NAMES.REKAP);
    const usageRaw = getSheetData(SHEET_NAMES.USAGE);
    const hppRaw = getSheetData(SHEET_NAMES.HPP);
    const kuponkuChannelRaw = getSheetData(SHEET_NAMES.KUPONKU_CHANNEL);
    const summaryKuponkuRaw = getSheetData(SHEET_NAMES.SUMMARY_KUPONKU);
    const belumAdaReportRaw = getSheetData(SHEET_NAMES.BELUM_ADA_REPORT);
    const bakCampaignRaw = getSheetData(SHEET_NAMES.BAK_CAMPAIGN);

    const rekapClean = transformRekapData(rekapRaw);
    const usageClean = transformUsageData(usageRaw);
    const hppClean   = transformHppData(hppRaw);

    // Relational join: USAGE to REKAP
    const usageMap = new Map();
    usageClean.forEach(u => {
      if (u.invoice) {
        const currentVal = usageMap.get(u.invoice) || 0;
        usageMap.set(u.invoice, currentVal + (u.total_usage || 0));
      }
    });

    rekapClean.forEach(r => {
      const invKey = r.invoice || '';
      r.actual_usage = usageMap.get(invKey) || 0;
      r.selisih = (r.revenue_dpp || 0) - r.actual_usage;
      r.hpp = 0;
      r.gop = 0;
    });

    const data = {
      rekap: rekapClean,
      usage: usageClean,
      hpp: hppClean,
      kuponku: [],
      kuponkuChannel: transformKuponkuChannelData(kuponkuChannelRaw),
      sms: parseSmsWorksheet(workbook.Sheets[SHEET_NAMES.SMS]),
      medsos: parseMedsosWorksheet(workbook.Sheets[SHEET_NAMES.MEDSOS]),
      waba: parseWabaWorksheet(workbook.Sheets[SHEET_NAMES.WABA]),
      summaryKuponku: transformSummaryKuponkuData(summaryKuponkuRaw),
      belumAdaReport: transformBelumAdaReportData(belumAdaReportRaw),
      bakCampaign: transformBakCampaignData(bakCampaignRaw),
    };

    return data;
}

export async function loadSourceData(env = process.env, fetchImpl = fetch) {
  const urls = [env.SHAREPOINT_MAIN_URL, env.SHAREPOINT_KUPONKU_URL];
  if (env.SHAREPOINT_OUTSTANDING_URL) urls.push(env.SHAREPOINT_OUTSTANDING_URL);
  if (!urls.every(value => { try { const u = new URL(value); return u.protocol === 'https:' && u.hostname.endsWith('.sharepoint.com'); } catch { return false; } })) {
    throw new Error('Sumber SharePoint belum dikonfigurasi.');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);
  try {
    const buffers = await Promise.all(urls.map(async (url, index) => {
      const response = await fetchImpl(url, { signal: controller.signal });
      if (!response.ok) throw new Error('Workbook ' + (['utama', 'Kuponku', 'Outstanding'][index]) + ' gagal diunduh (HTTP ' + response.status + ').');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new Error('Sumber tidak mengembalikan workbook XLSX.');
      return buffer;
    }));
    const data = parseMainWorkbook(buffers[0]);
    data.kuponku = parseKuponkuExcel(buffers[1], () => {}, { aggregate: true });
    if (buffers[2]) Object.assign(data, parseOutstandingWorkbook(buffers[2]));
    else data.outstandingError = 'Sumber workbook Outstanding belum dikonfigurasi.';
    return data;
  } finally { clearTimeout(timeout); controller.abort(); }
}
