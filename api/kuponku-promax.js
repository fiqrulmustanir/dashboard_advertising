import { authenticated, sendJson } from '../server/dashboardAuth.js';
import { fetchPromaxPages, loadPromax, loadPromaxUsers, loadDailyUsers } from '../server/promaxData.js';

const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export function campaignBrands(campaigns) {
  const groups = new Map();
  for (const campaign of campaigns) {
    const id = String(campaign.brand_id);
    if (!groups.has(id)) groups.set(id, { id, official: new Set(), derived: new Set() });
    const group = groups.get(id);
    const official = String(campaign.brand || '').trim();
    if (official && official !== id) group.official.add(official);
    // The campaign catalog lacks brand names. Remove only known schedule/type
    // suffixes, preserving outlet qualifiers and multiple names sharing one MID.
    const derived = String(campaign.campaign_name || '')
      .replace(/\s*\(?\b(?:JANUARI|FEBRUARI|MARET|APRIL|MEI|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|DESEMBER)\s*20\d{2}\)?\s*$/i, '')
      .replace(/\s*\(?PROMAX\)?\s*$/i, '').trim();
    if (derived) group.derived.add(derived);
  }
  return [...groups.values()].map(group => ({ id: group.id, name: [...(group.official.size ? group.official : group.derived)].join(' / ') || group.id, nameSource: group.official.size ? 'brand' : 'campaign' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}
export function campaignPeriod(campaign, today) {
  const start = String(campaign.start_date || '').slice(0, 10);
  const end = String(campaign.end_date || '').slice(0, 10);
  if (!validDate(start) || !validDate(end) || start > end) throw Error('Jadwal campaign tidak valid.');
  // Completed days keep the cutoff consistent across APIs with different today validation.
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const dataEnd = end < yesterday ? end : yesterday;
  return { start, end, dataEnd, pending: start > dataEnd, expired: (Date.parse(today) - Date.parse(start)) / 86400000 > 180 };
}
export function createPromaxHandler({ env = process.env, authorize = req => authenticated(req, env), request = fetch, now = () => new Date() } = {}) {
  return async (req, res) => {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return sendJson(res, 405, { ok: false }); }
    if (!authorize(req)) return sendJson(res, 401, { ok: false, message: 'Silakan masuk kembali.' });
    if (!env.KUPONKU_PROMAX_API_KEY || !env.KUPONKU_PROMAX_BASE_URL) return sendJson(res, 503, { ok: false, message: 'Isi KUPONKU_PROMAX_BASE_URL dan KUPONKU_PROMAX_API_KEY di konfigurasi server.' });
    const query = new URL(req.url, 'http://localhost').searchParams;
    const catalog = ['brands', 'campaigns'].includes(query.get('action'));
    if (!catalog && !query.get('campaign_id')) return sendJson(res, 400, { ok: false, message: 'Pilih campaign utama berdasarkan campaign_id.' });
    try {
      const campaigns = (await fetchPromaxPages(env, 'campaigns', {}, request)).map(row => ({ ...row, campaign_id: String(row.campaign_id), brand_id: String(row.brand_id) }));
      if (catalog) {
        const brands = campaignBrands(campaigns);
        return sendJson(res, 200, { ok: true, brands, campaigns });
      }
      const current = campaigns.find(c => c.campaign_id === query.get('campaign_id'));
      const comparisonId = query.get('comparison_campaign_id');
      const before = comparisonId ? campaigns.find(c => c.campaign_id === comparisonId) : null;
      if (!current || (comparisonId && !before) || (before && (before.brand_id !== current.brand_id || before.campaign_id === current.campaign_id))) return sendJson(res, 400, { ok: false, message: 'Pilih dua campaign berbeda dari brand yang sama, atau tampilkan satu campaign tanpa pembanding.' });
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now());
      const availableDays = campaign => {
        if (!campaign) return 0;
        const p = campaignPeriod(campaign, today);
        return p.pending || p.expired ? 0 : Math.round((Date.parse(p.dataEnd) - Date.parse(p.start)) / 86400000) + 1;
      };
      const alignedDays = Math.min(availableDays(current), availableDays(before));
      async function getCampaign(campaign) {
        if (!campaign) return null;
        const period = campaignPeriod(campaign, today);
        if (period.pending || period.expired) return { campaign, period, rows: [], warnings: [period.pending ? 'Campaign belum memiliki hari penuh untuk dilaporkan.' : 'Periode campaign berada di luar batas riwayat API 180 hari.'], failed: false };
        const scope = { brand_id: campaign.brand_id, campaign_id: campaign.campaign_id, start_date: period.start, end_date: period.dataEnd };
        const ends = new Set([period.dataEnd]);
        if (alignedDays) ends.add(new Date(Date.parse(period.start) + (alignedDays - 1) * 86400000).toISOString().slice(0, 10));
        const [data, uniqueUsers] = await Promise.all([
          loadPromax(env, { ...scope, breakdown: 'date,source_platform' }, request),
          Promise.all([...ends].map(end_date => loadPromaxUsers(env, { ...scope, end_date }, request))),
        ]);
        const platformIds = [...new Set([...data.rows.map(row => row.platform), ...uniqueUsers.flatMap(item => Object.keys(item.platforms))])];
        const dailyUsers = await loadDailyUsers(env, scope, platformIds, request);
        return { ...data, uniqueUsers, dailyUsers: dailyUsers.rows, warnings: [...data.warnings, ...new Set(uniqueUsers.flatMap(item => item.warnings)), ...dailyUsers.warnings], campaign, period, failed: data.warnings.length === 3 };
      }
      const [primary, comparison] = await Promise.all([getCampaign(current), getCampaign(before)]);
      return sendJson(res, 200, { ok: true, primary, comparison });
    } catch {
      return sendJson(res, 502, { ok: false, message: 'Gagal mengambil campaign Kuponku. Periksa konfigurasi, jadwal campaign, dan layanan API.' });
    }
  };
}
export default createPromaxHandler();
