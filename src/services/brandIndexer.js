import { getKuponkuUsageRows } from './kuponkuUsage.js';

function extractBrandColumnIndex(datasets = {}, column = 'brand') {
  const brands = new Map();
  for (const rows of Object.values(datasets)) {
    for (const row of rows || []) {
      if (typeof row[column] !== 'string') continue;
      const name = row[column].trim().replace(/\s+/g, ' ');
      if (!name || /^(?:-|0|null|undefined|#.*)$/i.test(name)) continue;
      const key = name.toLowerCase();
      if (!brands.has(key)) brands.set(key, name);
    }
  }
  return [...brands.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function extractChannelPeriodOptions(data, channel, filters = {}) {
  const rows = (channel === 'kuponku' ? data.kuponkuChannel ?? data.kuponku : data[channel]) || [];
  const optionRows = channel === 'kuponku' ? [...rows, ...getKuponkuUsageRows(rows, data.rekap)] : rows;
  const periodRows = optionRows.filter(row =>
    (!filters.year || row.year === filters.year)
    && (!filters.months?.length || filters.months.includes(row.month)),
  );
  return extractBrandColumnIndex({ rows: periodRows },
    channel === 'waba' || channel === 'medsos' ? 'nama_perusahaan' : 'brand');
}

export function searchBrands(query, brandList = [], limit = 20) {
  if (!query || !query.trim()) {
    return brandList.slice(0, limit);
  }

  const q = query.trim().toLowerCase();
  const startsWith = [];
  const contains = [];

  for (const brand of brandList) {
    const lower = brand.toLowerCase();
    if (lower.startsWith(q)) {
      startsWith.push(brand);
    } else if (lower.includes(q)) {
      contains.push(brand);
    }
    if (startsWith.length + contains.length >= limit * 2) {
      break;
    }
  }

  return [...startsWith, ...contains].slice(0, limit);
}
