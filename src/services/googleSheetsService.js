import { readWorksheet } from './worksheetHeaders.js';
import * as XLSX from 'xlsx';
import { readXlsxResponse } from './xlsxResponse.js';
import { fetchOutstandingData } from './outstandingData.js';
import { fetchKuponkuExcel } from './kuponkuExcel.js';
import { parseWabaWorksheet } from './parseWabaWorksheet.js';
import { parseMedsosWorksheet } from './parseMedsosWorksheet.js';
import { parseSmsWorksheet } from './parseSmsWorksheet.js';
import { EXPORT_URL, KUPONKU_EXPORT_URL, SHEET_NAMES } from '../config/googleSheetsConfig';
import {
  transformRekapData,
  transformUsageData,
  transformHppData,
  transformKuponkuChannelData,
  transformSummaryKuponkuData,
  transformBelumAdaReportData,
  transformBakCampaignData,
} from './dataTransformer';

export class GoogleSheetsService {
  async fetchAllData({ onProgress = () => {} } = {}) {
    const [response, kuponkuClean, outstandingData] = await Promise.all([
      fetch(EXPORT_URL, { cache: 'no-store' }),
      fetchKuponkuExcel(KUPONKU_EXPORT_URL, onProgress),
      fetchOutstandingData(),
    ]);

    if (!response.ok) {
      throw new Error(`HTTP error MAIN! status: ${response.status}`);
    }

    onProgress('Mengolah data keuangan dan channel…');
    const arrayBuffer = await readXlsxResponse(response, 'data.xlsx');
    const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: false });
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
    const hppClean = transformHppData(hppRaw);

    const usageMap = new Map();
    usageClean.forEach(u => {
      if (u.invoice) {
        usageMap.set(u.invoice, (usageMap.get(u.invoice) || 0) + (u.total_usage || 0));
      }
    });

    rekapClean.forEach(r => {
      const invKey = r.invoice || '';
      r.actual_usage = usageMap.get(invKey) || 0;
      r.selisih = (r.revenue_dpp || 0) - r.actual_usage;
      r.hpp = 0;
      r.gop = 0;
    });

    return {
      ...outstandingData,
      rekap: rekapClean,
      usage: usageClean,
      hpp: hppClean,
      kuponku: kuponkuClean,
      kuponkuChannel: transformKuponkuChannelData(kuponkuChannelRaw),
      sms: parseSmsWorksheet(workbook.Sheets[SHEET_NAMES.SMS]),
      medsos: parseMedsosWorksheet(workbook.Sheets[SHEET_NAMES.MEDSOS]),
      waba: parseWabaWorksheet(workbook.Sheets[SHEET_NAMES.WABA]),
      summaryKuponku: transformSummaryKuponkuData(summaryKuponkuRaw),
      belumAdaReport: transformBelumAdaReportData(belumAdaReportRaw),
      bakCampaign: transformBakCampaignData(bakCampaignRaw),
    };
  }
}

export const googleSheetsService = new GoogleSheetsService();
