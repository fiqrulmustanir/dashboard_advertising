/**
 * Data transformation and normalization pipeline for advertising workbooks.
 */

/**
 * Full transformation pipeline for REKAP revenue data.
 */
export function transformRekapData(rawData) {
  return rawData
    .map((row) => {
      const dateInvoice = parseDate(row.date_invoice);
      return {
        cust_id: cleanString(row.cust_id ?? row.custid),
        provider: cleanString(row.provider),
        nama_merchant: cleanString(row.nama_merchant),
        brand: cleanString(row.brand),
        no_soa: cleanString(row.no_soa),
        invoice: cleanString(row.invoice),
        date_invoice: dateInvoice,
        due_date: parseDate(row.due_date),
        sales: cleanString(row.sales || row.nama_sales),
        sub_produk: normalizeSubProduct(row.sub_produk),
        campaign: cleanString(row.campaign),
        type: cleanString(row.type),
        revenue_dpp: parseNumber(row.revenue_dpp ?? row.revanue_dpp),
        total_revenue: parseNumber(row.total_revenue),
        status_payment: normalizePaymentStatus(row.status_payment),
        cek_bukpot: cleanString(row.cek_bukpot),
        status_bukpot: cleanString(row.status_bukpot),
        periode: cleanString(row.periode),
        ket: cleanString(row.ket),
        // Derived: extracted from parsed date string (YYYY-MM-DD)
        month: isoMonth(dateInvoice),
        year: isoYear(dateInvoice),
      };
    })
    // Drop rows with no invoice AND no revenue_dpp (likely empty rows from Excel)
    .filter((r) => r.invoice || r.revenue_dpp > 0);
}

/**
 * Transform HPP (cost) data.
 * Key fix: tahun stored as integer to avoid float strict-equality failure.
 */
export function transformHppData(rawData) {
  return rawData
    .map((row) => ({
      // parseInt to avoid 2025.0 !== 2025 in strict comparison
      tahun: row.tahun != null ? parseInt(String(row.tahun), 10) : null,
      bulan: cleanString(row.bulan),
      sub_product: normalizeSubProduct(row.sub_product),
      // Fallback 0 for empty/NaN HPP cells (e.g., WABA row has 0/empty)
      hpp: parseNumber(row.hpp),
    }))
    .filter((r) => r.tahun && r.bulan); // Drop empty header/footer rows
}

/**
 * Transform USAGE data.
 *
 * CRITICAL FIX (2026-09-28 v2):
 *  - Column G (` USAGE ` → normalized key `usage`) is the ONLY source for monetary value.
 *    Column H (`TOTAL USAGE` → `total_usage`) contains text labels ("DEPOSIT", "PREPAID",
 *    "CREDIT LIMIT") in 2026 rows, so it MUST be excluded from monetary parsing.
 *  - Year: from TAHUN column (integer); fallback extracts 4-digit year from BULAN string.
 *  - Month: from BULAN column, now parsed via regex word-boundary matching to handle both
 *    2025 format ("Desember") and 2026 format ("01. Januari 2026").
 *  - Monetary value: uses cleanUsageValue() to handle scientific notation, dot-separated
 *    thousands ("1.500.000"), and plain numbers from SheetJS raw mode.
 */
export function transformUsageData(rawData) {
  return rawData
    .map((row) => {
      // SATU-SATUNYA kolom yang berisi nilai nominal uang transaksi untuk 2025 dan 2026 adalah G (' USAGE ')
      const usageVal = row.usage;

      // ── Year & Month: from BULAN column to handle 2026 format ("01. Januari 2026") ──
      const bulanStr = cleanString(row.bulan); 
      let tahun = row.tahun != null ? parseInt(String(row.tahun), 10) : NaN;
      if (isNaN(tahun)) {
        // Fallback: extract 4-digit year from BULAN column
        const yearMatch = bulanStr.match(/\b(20\d{2})\b/);
        tahun = yearMatch ? parseInt(yearMatch[1], 10) : null;
      }

      // ── Month: normalize to integer 1-12 ──
      const bulanNum = normalizeMonth(bulanStr);

      return {
        invoice: cleanString(row.invoice),
        total_usage: parseSafeNumber(usageVal),
        tahun,
        bulan: bulanStr,
        month: bulanNum,
        year: tahun,
      };
    })
    .filter((r) => r.invoice); 
}

/**
 * Transform Kuponku (LBA & voucher campaigns) data.
 * Updated to use new 'Report Daily' sheet format.
 */
export function transformKuponkuData(rawData) {
  return rawData.map((row) => {
    // New Excel has 'Date' column which normalizes to 'date'
    const dateVal = parseDate(row.date || row.tanggal);
    
    return {
      tanggal: dateVal,
      // For counting campaigns based on brand/merchant name
      brand: cleanString(row.merchant_name || row.brand),
      
      // New columns from Report Daily
      broadcast_success: parseNumber(row.total_success_broadcast),
      redeem: parseNumber(row.total_success_redeem),
      
      // Keep old mapped properties if still referenced anywhere else, fallback to 0
      jumlah_sms: parseNumber(row.total_broadcast || row.jumlah_sms),
      report_sistem: parseNumber(row.total_success_redeem),
      
      month: isoMonth(dateVal),
      year: isoYear(dateVal) || 2026,
    };
  });
}

/** Channel KPIs use the Kuponku sheet; year/month slicers follow END DATE. */
export function transformKuponkuChannelData(rawData) {
  return rawData.map(row => {
    const tanggal = parseDate(row.tanggal);
    const startDate = parseDate(row.start_date);
    const endDate = parseDate(row.end_date);
    return {
      tanggal,
      start_date: startDate,
      end_date: endDate,
      tanggal_usage: parseDate(row.tanggal_usage),
      sales: cleanString(row.sales || row.nama_sales),
      payment_method: cleanString(row.payment_method),
      invoice: cleanString(row.invoice),
      brand: cleanString(row.brand),
      nama_perusahaan: cleanString(row.nama_perusahaan),
      provider: cleanString(row.provider),
      status: cleanString(row.status),
      status_approval_bak: cleanString(row.status_approval_bak),
      jumlah_sms: parseNumber(row.jumlah_sms),
      broadcast_success: parseNumber(row.broadcast_success),
      report_sistem: parseNumber(row.report_sistem),
      bak: parseNumber(row.bak),
      nominal: parseNumber(row.nominal),
      budget: parseNumber(row.budget),
      total: parseNumber(row.total),
      month: isoMonth(endDate),
      year: isoYear(endDate),
    };
  }).filter(row => row.brand || row.nama_perusahaan || row.status || row.status_approval_bak);
}

/** Transform SMS (regular / commercial broadcast) data. */
function parseSmsCount(value) {
  // Some workbook cells list batches as "4000, 2000"; comma-space separates counts.
  if (typeof value === 'string' && /\d\s*,\s+\d/.test(value)) {
    return value.split(/,\s+/).reduce((sum, part) => sum + parseNumber(part), 0);
  }
  return parseNumber(value);
}

export function transformSmsData(rawData) {
  return rawData.map((row) => {
    const date = parseDate(row.date);
    const startDate = parseDate(row.start_date || row.date);
    const endDate = parseDate(row.end_date);
    const month = isoMonth(date);
    return {
      date,
      provider: cleanString(row.provider),
      invoice: cleanString(row.invoice),
      nama_perusahaan: cleanString(row.nama_perusahaan),
      brand: cleanString(row.brand),
      sender_id: cleanString(row.sender_id),
      sales: cleanString(row.sales || row.nama_sales),
      start_date: startDate,
      end_date: endDate,
      type: cleanString(row.type) || 'Regular',
      reg_cpl: cleanString(row.reg_cpl || row['reg/cpl']),
      sms_sistem_sukses: parseNumber(row.sms_sistem_sukses),
      sms_sistem_failed: parseNumber(row.sms_sistem_failed),
      sms_komersil: parseSmsCount(row.sms_komersil),
      sms_order: parseSmsCount(row.sms_order),
      sms_real: parseNumber(row.sms_real),
      price_per_sms: parseNumber(row.price_per_sms),
      total: parseNumber(row.total),
      hpp: parseNumber(row.total_hpp),
      status_payment: normalizePaymentStatus(row.status_payment),
      bulan: month,
      month,
      year: isoYear(date),
    };
  });
}

/**
 * Transform Medsos (social media ads) data.
 */
export function transformMedsosData(rawData) {
  return rawData.map((row) => {
    const date = parseDate(row.date);
    const startDate = parseDate(row.start_date || row.date);
    const endDate = parseDate(row.end_date);
    return {
      date,
      provider: cleanString(row.provider),
      invoice: cleanString(row.invoice),
      brand: cleanString(row.brand),
      nama_perusahaan: cleanString(row.nama_perusahaan),
      nama_campaign: cleanString(row.nama_campaign),
      sales: cleanString(row.sales || row.nama_sales),
      start_date: startDate,
      end_date: endDate,
      jumlah_hari: parseNumber(row.jumlah_hari) || 1,
      placement: cleanString(row.placement) || 'Feed',
      goals: cleanString(row.goals) || 'Awareness',
      cta: cleanString(row.cta) || 'Learn More',
      status_campaign: cleanString(row.status_campaign) || 'Active',
      daily_budget: parseNumber(row.daily_budget),
      total_usage: parseNumber(row.total_usage),
      result: parseNumber(row.result),
      hpp: parseNumber(row.hpp),
      dpp: parseNumber(row.dpp),
      month: isoMonth(date),
      year: isoYear(date),
    };
  });
}

/**
 * Transform WABA (WhatsApp Business API) data.
 */
export function transformWabaData(rawData) {
  return rawData.map((row) => {
    const date = parseDate(row.date);
    const startDate = parseDate(row.start_date || row.date);
    const endDate = parseDate(row.end_date);
    const month = isoMonth(date);
    return {
      date,
      provider: cleanString(row.provider),
      invoice: cleanString(row.invoice),
      nama_perusahaan: cleanString(row.nama_perusahaan ?? row.perusahaan),
      sales: cleanString(row.sales || row.nama_sales),
      brand: cleanString(row.brand),
      start_date: startDate,
      end_date: endDate,
      type: cleanString(row.type) || 'Marketing',
      impression: parseNumber(row.impression),
      terkirim_sistem: parseNumber(row.terkirim_sistem),
      price: parseNumber(row.price),
      total_price: parseNumber(row.total_price),
      hpp: parseNumber(row.hpp),
      usage: parseNumber(row.usage),
      bulan: month,
      month,
      year: isoYear(date),
    };
  });
}

/**
 * Transform SUMMARY KUPONKU operator benchmark data.
 */
export function transformSummaryKuponkuData(rawData) {
  return rawData.map((row) => {
    const monthNum = normalizeMonth(cleanString(row.month || row.bulan));
    return {
      bulan: cleanString(row.bulan),
      month: typeof monthNum === 'string' ? parseInt(monthNum, 10) : monthNum,
      tsel_campaign: parseNumber(row.tsel_campaign || row.tsel_campaigns),
      tsel_jumlah_campaign: parseNumber(row.tsel_jumlah_campaign),
      tsel_redeem: parseNumber(row.tsel_redeem || row.tsel_redemptions),
      tsel_jumlah_redeem: parseNumber(row.tsel_jumlah_redeem),
      isat_campaign: parseNumber(row.isat_campaign || row.isat_campaigns),
      isat_jumlah_campaign: parseNumber(row.isat_jumlah_campaign),
      isat_redeem: parseNumber(row.isat_redeem || row.isat_redemptions),
      isat_jumlah_redeem: parseNumber(row.isat_jumlah_redeem),
    };
  });
}

/**
 * Transform BELUM ADA REPORT data.
 */
export function transformBelumAdaReportData(rawData) {
  return rawData.map((row) => {
    const startDate = parseDate(row.start_date || row.tanggal);
    const endDate = parseDate(row.end_date);
    return {
      tanggal: parseDate(row.tanggal) || startDate,
      provider: cleanString(row.provider),
      brand: cleanString(row.brand),
      nama_perusahaan: cleanString(row.nama_perusahaan),
      start_date: startDate,
      end_date: endDate,
      status_report: cleanString(row.status_report),
      report_sistem: parseNumber(row.report_sistem),
      report_merchant: parseNumber(row.report_merchant),
      selisih: parseNumber(row.selisih),
      status_approval_bak: cleanString(row.status_approval_bak),
      nominal_pipeline: parseNumber(row.nominal_pipeline),
      month: isoMonth(startDate),
      year: isoYear(startDate) || 2025,
    };
  });
}

/**
 * Transform BAK CAMPAIGN data.
 */
export function transformBakCampaignData(rawData) {
  return rawData.map((row) => {
    const startDate = parseDate(row.start_date || row.tanggal);
    const endDate = parseDate(row.end_date);
    return {
      tanggal: parseDate(row.tanggal) || startDate,
      provider: cleanString(row.provider),
      brand: cleanString(row.brand),
      nama_perusahaan: cleanString(row.nama_perusahaan),
      start_date: startDate,
      end_date: endDate,
      bak_sistem: parseNumber(row.bak_sistem),
      bak_merchant: parseNumber(row.bak_merchant),
      bak_disetujui: parseNumber(row.bak_disetujui),
      nominal_bak: parseNumber(row.nominal_bak),
      status_bak: cleanString(row.status_bak),
      month: isoMonth(startDate),
      year: isoYear(startDate) || 2025,
    };
  });
}


// ─────────────────────────────────────────────────────────────────
// TYPE COERCION & CLEANING UTILITIES
// ─────────────────────────────────────────────────────────────────

/**
 * Parse a number from various formats:
 * - Scientific notation: 1.08215e+10 → 10821500000
 * - Currency strings: "Rp 1.250.000" → 1250000
 * - Comma decimals: "1.250.000,50" → 1250000.50
 * - Empty/null → 0
 */
export function parseNumber(value) {
  if (value === null || value === undefined || value === '') return 0;

  if (typeof value === 'number') {
    return isNaN(value) ? 0 : value;
  }

  let str = String(value).trim();

  // Remove currency prefix
  str = str.replace(/^Rp\.?\s*/i, '');

  // Excel can store Indonesian thousands as text even when read with raw:true.
  if (/^-?\d{1,3}(?:\.\d{3})+$/.test(str)) str = str.replace(/\./g, '');

  // Detect Indonesian format: dots as thousands, comma as decimal
  if (str.includes(',') && str.includes('.')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',') && !str.includes('.')) {
    const parts = str.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      str = str.replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  }

  str = str.replace(/[^0-9.\-eE+]/g, '');
  const num = Number(str);
  return isNaN(num) ? 0 : num;
}

function parseSafeNumber(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  
  let s = String(val).trim();
  if (!s) return 0;
  
  // Tangani scientific notation (e.g., 4.302e+06, 1.59145e+08)
  if (/^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) {
    return Number(s);
  }
  
  // Tangani format ribuan lokal Indonesia (1.500.000 -> 1500000)
  s = s.replace(/[^0-9,-]/g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}
/**
 * Parse dates into ISO YYYY-MM-DD string.
 * AUDIT FIX: Now handles JS Date objects (from SheetJS when cellDates:true),
 * in addition to Excel serial numbers, ISO strings, and DD/MM/YYYY strings.
 */
export function parseDate(value) {
  if (value === null || value === undefined || value === '') return null;

  // ── FIX 1: Handle native JS Date objects (SheetJS cellDates:true) ──
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    const yyyy = value.getFullYear();
    const mm = String(value.getMonth() + 1).padStart(2, '0');
    const dd = String(value.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  // ── Excel serial date number ──
  if (typeof value === 'number') {
    return excelSerialToISO(value);
  }

  let str = String(value).trim();

  // Already ISO format
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.substring(0, 10);
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const slashMatch = str.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (slashMatch) {
    const [, dd, mm, yyyy] = slashMatch;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  // Text date like "15 Jan 2025"
  const textMatch = str.match(/^(\d{1,2})\s+(\w+)\s+(\d{4})$/);
  if (textMatch) {
    const [, dd, monthStr, yyyy] = textMatch;
    const mmIndex = normalizeMonth(monthStr);
    if (mmIndex) return `${yyyy}-${String(mmIndex).padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }

  // Fallback: try native Date parsing
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d.toISOString().substring(0, 10);
  }

  return null;
}

/**
 * Convert Excel serial date to ISO string.
 * Excel epoch: Jan 1, 1900 (with Lotus 1-2-3 bug for Feb 29, 1900).
 */
function excelSerialToISO(serial) {
  const excelEpoch = new Date(1899, 11, 30); // Dec 30, 1899
  const date = new Date(excelEpoch.getTime() + serial * 86400000);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

const MONTH_MAP = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, ags: 8, agu: 8,
  september: 9, sep: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12
};

export function normalizeMonth(val) {
  if (val == null) return null;
  if (typeof val === 'number' && val >= 1 && val <= 12) return val;
  
  const str = String(val).toLowerCase();
  for (const [name, index] of Object.entries(MONTH_MAP)) {
    // Regex word boundary agar cocok baik untuk "Desember" maupun "08. Agustus 2026"
    if (new RegExp(`\\b${name}\\b`, 'i').test(str)) {
      return index;
    }
  }
  return null;
}
/**
 * Extract integer month (1–12) from an ISO date string.
 */
function isoMonth(isoStr) {
  if (!isoStr || typeof isoStr !== 'string' || isoStr.length < 7) return null;
  return parseInt(isoStr.substring(5, 7), 10);
}

/**
 * Extract integer year from an ISO date string.
 */
function isoYear(isoStr) {
  if (!isoStr || typeof isoStr !== 'string' || isoStr.length < 4) return null;
  return parseInt(isoStr.substring(0, 4), 10);
}

/**
 * Clean a string value: trim whitespace, handle nulls.
 */
function cleanString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/**
 * Normalize sub-product names to consistent labels.
 */
function normalizeSubProduct(value) {
  if (!value) return 'Unknown';
  const v = String(value).trim().toUpperCase();
  if (v.includes('WABA') || v.includes('WHATSAPP') || v.includes('WA ADS')) return 'WABA';
  if (v.includes('MEDSOS') || v.includes('SOSIAL') || v.includes('SOCIAL') || v.includes('META') || v.includes('SOCMED')) return 'Social Media';
  if (v.includes('KUPON') || v.includes('COUPON') || v.includes('LBA') || v.includes('TGT')) return 'Kuponku LBA';
  if (v.includes('SMS') || v.includes('BROADCAST')) return 'SMS Broadcast';
  return cleanString(value);
}

/**
 * Normalize payment status to consistent values.
 */
function normalizePaymentStatus(value) {
  if (!value) return 'OUTSTANDING';
  const v = String(value).trim().toUpperCase();
  if (v === 'LUNAS' || v === 'PAID' || v === 'DONE') return 'PAID';
  if (v.includes('OVERDUE') || v.includes('JATUH TEMPO')) return 'OVERDUE';
  return 'OUTSTANDING';
}
