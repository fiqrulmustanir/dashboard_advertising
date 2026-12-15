export const PROMAX_PLATFORMS = [
  { id: 'meta', name: 'Meta Ads', color: 'var(--chart-cyan)' },
  { id: 'google', name: 'Google Ads', color: 'var(--chart-blue)' },
  { id: 'openai', name: 'Open Ai', color: 'var(--chart-green)' },
  { id: 'tiktok', name: 'Tiktok', color: 'var(--chart-purple)' },
  { id: 'sms', name: 'SMS', color: 'var(--chart-orange)' },
  { id: 'mytelkomsel', name: 'MyTelkomsel', color: 'var(--chart-red)' },
  { id: 'byu', name: 'ByU', color: 'var(--chart-pink)' },
  { id: 'indosat', name: 'SMS Indosat', color: 'var(--chart-orange)' },
  { id: 'facebook', name: 'Facebook Ads', color: 'var(--chart-blue)' },
  { id: 'instagram', name: 'Instagram Ads', color: 'var(--chart-purple)' },
];

export const PROMAX_COST_METRICS = { costPerRedeem: 'redeem', costPerRelease: 'release' };
export const PROMAX_USER_METRICS = ['uniqueRelease', 'uniqueRedeem', 'newUsers'];

export function promaxUnitCost(spent, quantity) {
  if (!Number.isFinite(spent) || spent < 0 || !Number.isFinite(quantity) || quantity <= 0) return null;
  const result = spent / quantity;
  return Number.isFinite(result) ? result : null;
}

// Blank workbook cells are unknown, not zero. Keep explicit zeroes intact.
export function summarizePromax(rows, start, end, brand = '') {
  const selected = rows.filter(r => r.date >= start && r.date <= end && (!brand || r.brand === brand));
  const sum = records => {
    const totals = Object.fromEntries(['spent', 'redeem', 'release'].map(key => {
      const values = records.map(r => r[key]).filter(Number.isFinite);
      return [key, values.length ? values.reduce((a, b) => a + b, 0) : null];
    }));
    // Aggregate spend and coupon counts first, never average platform unit costs.
    return { ...totals, ...Object.fromEntries(Object.entries(PROMAX_COST_METRICS).map(([key, denominator]) =>
      [key, promaxUnitCost(totals.spent, totals[denominator])])) };
  };
  return { total: sum(selected), platforms: Object.fromEntries(PROMAX_PLATFORMS.map(p => [p.id, sum(selected.filter(r => r.platform === p.id))])) };
}

export function promaxGrowth(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / previous * 100;
}

const dayCount = (start, end) => Math.max(0, Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1) || 0;
export function comparePromax(primary, comparison, mode = 'auto') {
  const availableDays = item => !item || item.period.pending || item.period.expired ? 0 : dayCount(item.period.start, item.period.dataEnd);
  const leftDays = availableDays(primary), rightDays = availableDays(comparison);
  const aligned = Boolean(comparison) && leftDays > 0 && rightDays > 0 && (mode === 'aligned' || (mode === 'auto' && leftDays !== rightDays));
  const length = Math.min(leftDays, rightDays);
  function select(item, count) {
    const start = item?.period.start || '';
    const days = aligned ? length : count;
    const end = days ? new Date(Date.parse(start) + (days - 1) * 86400000).toISOString().slice(0, 10) : '';
    const rows = (item?.rows || []).filter(row => days && row.date >= start && row.date <= end);
    const summary = summarizePromax(rows, start, end);
    const users = item?.uniqueUsers?.find(aggregate => aggregate.start === start && aggregate.end === end);
    for (const key of PROMAX_USER_METRICS) {
      summary.total[key] = Number.isFinite(users?.total?.[key]) ? users.total[key] : null;
      for (const p of PROMAX_PLATFORMS) summary.platforms[p.id][key] = Number.isFinite(users?.platforms?.[p.id]?.[key]) ? users.platforms[p.id][key] : null;
    }
    const dailyUsers = (item?.dailyUsers || []).filter(row => days && row.date >= start && row.date <= end);
    return { ...summary, start, end, days, rows, dailyUsers };
  }
  const current = select(primary, leftDays), before = select(comparison, rightDays);
  // Only compare fully observed days for the same platforms; missing rows are not zero.
  function growth(key, platform) {
    if (!comparison || !current.days || !before.days) return null;
    if (PROMAX_USER_METRICS.includes(key)) return promaxGrowth(platform ? current.platforms[platform][key] : current.total[key], platform ? before.platforms[platform][key] : before.total[key]);
    const dependencies = PROMAX_COST_METRICS[key] ? ['spent', PROMAX_COST_METRICS[key]] : [key];
    const platforms = platform ? [platform] : PROMAX_PLATFORMS.map(p => p.id).filter(id =>
      current.rows.some(r => r.platform === id && dependencies.some(k => Number.isFinite(r[k]))) || before.rows.some(r => r.platform === id && dependencies.some(k => Number.isFinite(r[k]))));
    if (!platforms.length || !platforms.every(id => [current, before].every(data =>
      dependencies.every(k => new Set(data.rows.filter(r => r.platform === id && Number.isFinite(r[k])).map(r => r.date)).size === data.days)))) return null;
    return promaxGrowth(platform ? current.platforms[platform][key] : current.total[key], platform ? before.platforms[platform][key] : before.total[key]);
  }
  return { current, before, aligned, growth };
}
