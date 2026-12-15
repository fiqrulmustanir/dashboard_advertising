const platforms = { 'Meta Ads': 'meta', 'Google Ads': 'google', ChatGPT: 'openai', 'Tiktok Ads': 'tiktok', 'SMS Telkomsel': 'sms', MyTelkomsel: 'mytelkomsel', ByU: 'byu', 'SMS Indosat': 'indosat', 'Facebook Ads': 'facebook', 'Instagram Ads': 'instagram' };

export async function fetchPromaxPages(env, endpoint, params = {}, request = fetch) {
  const baseUrl = String(env.KUPONKU_PROMAX_BASE_URL || '').trim();
  const apiKey = String(env.KUPONKU_PROMAX_API_KEY || '').trim();
  if (!baseUrl || !apiKey) throw Error('Konfigurasi Kuponku Performax belum lengkap.');
  if (/[\r\n]/.test(apiKey)) throw Error('API key Kuponku mengandung baris baru di tengah nilai.');
  const url = new URL(baseUrl.replace(/\/$/, '') + '/' + (endpoint === 'user-summary' ? endpoint : 'kuponku-' + endpoint));
  if (url.protocol !== 'https:' || url.username || url.password) throw Error('Base URL Kuponku harus HTTPS tanpa kredensial.');
  const all = []; const seen = new Set();
  for (let page = 1; page <= 200; page++) {
    url.search = new URLSearchParams({ ...params, page: String(page), limit: '100' });
    const response = await request(url, { headers: { Authorization: `Bearer ${apiKey}` }, redirect: 'error', signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw Error(`${endpoint}: HTTP ${response.status}`);
    const body = await response.json();
    if (body.status !== 'success' || !Array.isArray(body.data)) throw Error(`${endpoint}: format respons tidak valid.`);
    // n8n emits [{}] when a query has no results (Always Output Data).
    // Only discard truly empty objects; malformed nonempty records still fail validation.
    body.data = body.data.filter(row => !(row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).length === 0));
    if (body.data.length) {
      const signature = JSON.stringify(body.data);
      if (seen.has(signature)) throw Error(`${endpoint}: halaman berulang.`);
      seen.add(signature); all.push(...body.data);
    }
    if (!body.data.length || body.pagination?.has_next_page === false || (body.pagination?.has_next_page !== true && body.data.length < 100)) return all;
  }
  throw Error(`${endpoint}: batas paginasi terlampaui.`);
}

export function normalizePromax(records, key) {
  return records.map(row => {
    const fields = key === 'spent' ? ['total_spend'] : key === 'release' ? ['total_release_coupons'] : ['total_redeem_coupons', 'total_redemption_coupons', 'total_redemptions'];
    const field = fields.find(f => Object.hasOwn(row, f));
    if (!field || row[field] === null || row[field] === '' || !Number.isFinite(Number(row[field]))) throw Error(`${key}: field jumlah belum valid; perlu verifikasi respons API.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.the_date) || !row.brand_id || !platforms[row.source_platform]) throw Error(`${key}: dimensi tanggal, brand, atau platform tidak dikenali.`);
    return { date: row.the_date, campaignId: row.campaign_id == null ? null : String(row.campaign_id), brand: String(row.brand_id), brandName: String(row.brand || row.brand_id), platform: platforms[row.source_platform], spent: null, release: null, redeem: null, [key]: Number(row[field]) };
  });
}

export async function loadPromax(env, params, request = fetch) {
  const results = await Promise.allSettled([['ad-platforms', 'spent'], ['releases', 'release'], ['redemptions', 'redeem']].map(async ([endpoint, key]) => {
    const rows = normalizePromax(await fetchPromaxPages(env, endpoint, params, request), key);
    if (params.campaign_id && rows.some(row => row.campaignId !== String(params.campaign_id) || row.brand !== String(params.brand_id) || row.date < params.start_date || row.date > params.end_date)) throw Error(`${endpoint}: respons tidak sesuai campaign, brand, atau periode yang diminta.`);
    return { key, rows };
  }));
  const rows = []; const warnings = [];
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') rows.push(...result.value.rows);
    else warnings.push(`${['Ads Spent', 'Release', 'Redeem'][index]} belum tersedia (${result.reason.name === 'TimeoutError' ? 'batas waktu terlampaui' : result.reason.message}).`);
  });
  return { rows, warnings, updatedAt: new Date().toISOString() };
}

// Distinct users are not additive across dates or platforms. Keep period
// aggregates separate from the daily coupon/spend records.
export function normalizePromaxUsers(totalRows, platformRows, params, key) {
  const couponFields = key === 'uniqueRelease' ? ['total_release_coupons'] : ['total_redeem_coupons', 'total_redemption_coupons', 'total_redemptions'];
  const count = value => {
    if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isSafeInteger(Number(value)) || Number(value) < 0) throw Error('Invalid user count');
    return Number(value);
  };
  function validate(row, byPlatform) {
    if (String(row.campaign_id) !== String(params.campaign_id) || String(row.brand_id) !== String(params.brand_id) || Object.hasOwn(row, 'the_date') || (!byPlatform && Object.hasOwn(row, 'source_platform'))) throw Error('Invalid user scope');
    const users = count(row.total_unique_users);
    if (users > count(row[couponFields.find(field => Object.hasOwn(row, field))])) throw Error('Users exceed coupons');
    return users;
  }
  if (totalRows.length !== 1) throw Error('Missing or duplicate user total');
  const total = validate(totalRows[0], false), byPlatform = {};
  for (const row of platformRows) {
    const id = platforms[row.source_platform];
    if (!id || Object.hasOwn(byPlatform, id)) throw Error('Invalid or duplicate user platform');
    byPlatform[id] = validate(row, true);
  }
  const values = Object.values(byPlatform);
  if (total < Math.max(0, ...values) || total > values.reduce((sum, value) => sum + value, 0)) throw Error('Inconsistent user aggregates');
  return { total, platforms: byPlatform };
}

export async function loadPromaxUsers(env, params, request = fetch) {
  // Explicit allowlist: never forward a daily breakdown to the total query.
  const scope = { campaign_id: params.campaign_id, brand_id: params.brand_id, start_date: params.start_date, end_date: params.end_date };
  const metrics = [['releases', 'uniqueRelease'], ['user-summary', 'uniqueRedeem']];
  const results = await Promise.allSettled(metrics.map(async ([endpoint, key]) => {
    const query = endpoint === 'user-summary' ? { ...scope, fields: 'total_redeems,unique_users,new_users,existing_repeat_users' } : scope;
    const [total, byPlatform] = await Promise.all([
      fetchPromaxPages(env, endpoint, query, request),
      fetchPromaxPages(env, endpoint, { ...query, breakdown: 'source_platform' }, request),
    ]);
    if (endpoint === 'user-summary') return normalizeUserSummary(total, byPlatform, scope);
    return normalizePromaxUsers(total, byPlatform, scope, key);
  }));
  const total = {}, byPlatform = {}, warnings = [];
  results.forEach((result, index) => {
    const key = metrics[index][1];
    total[key] = result.status === 'fulfilled' ? result.value.total : null;
    if (result.status === 'fulfilled') for (const [id, value] of Object.entries(result.value.platforms)) (byPlatform[id] ||= {})[key] = value;
    else warnings.push(`User unik ${index ? 'redeem' : 'release'} belum tersedia atau respons agregat tidak konsisten.`);
    if (key === 'uniqueRedeem') {
      total.newUsers = result.status === 'fulfilled' ? result.value.newUsers.total : null;
      if (result.status === 'fulfilled') for (const [id, value] of Object.entries(result.value.newUsers.platforms)) (byPlatform[id] ||= {}).newUsers = value;
    }
  });
  return { start: scope.start_date, end: scope.end_date, total, platforms: byPlatform, warnings };
}

export function normalizeUserSummary(totalRows, platformRows, scope) {
  const convert = rows => rows.map(row => {
    const valid = value => ['number', 'string'].includes(typeof value) && String(value).trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
    if (!['unique_users', 'new_users', 'existing_repeat_users', 'total_redeems'].every(key => valid(row[key])) || Number(row.unique_users) !== Number(row.new_users) + Number(row.existing_repeat_users)) throw Error('Invalid user segments');
    return { ...row, total_unique_users: row.unique_users, total_redeem_coupons: row.total_redeems };
  });
  const total = convert(totalRows), byPlatform = convert(platformRows);
  const unique = normalizePromaxUsers(total, byPlatform, scope, 'uniqueRedeem');
  const newUsers = normalizePromaxUsers(total.map(row => ({ ...row, total_unique_users: row.new_users })), byPlatform.map(row => ({ ...row, total_unique_users: row.new_users })), scope, 'uniqueRedeem');
  return { ...unique, newUsers };
}

export function normalizeDailyUsers(records, scope, platform = '') {
  const dates = new Set();
  return records.map(row => {
    const day = row.the_date;
    const validCount = value => ['number', 'string'].includes(typeof value) && String(value).trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
    if (String(row.campaign_id) !== String(scope.campaign_id) || String(row.brand_id) !== String(scope.brand_id)
      || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day
      || day < scope.start_date || day > scope.end_date || dates.has(day)
      || (Object.hasOwn(row, 'source_platform') && (!platform || platforms[row.source_platform] !== platform))
      || !['unique_users', 'new_users', 'existing_repeat_users', 'total_redeems'].every(key => validCount(row[key]))
      || Number(row.unique_users) !== Number(row.new_users) + Number(row.existing_repeat_users)
      || Number(row.unique_users) > Number(row.total_redeems)) throw Error('Invalid daily user response');
    dates.add(day);
    return { date: day, platform, uniqueRedeem: Number(row.unique_users), newUsers: Number(row.new_users) };
  });
}

export async function loadDailyUsers(env, scope, platformIds, request = fetch) {
  const sources = ['', ...Object.keys(platforms).filter(name => platformIds.includes(platforms[name]))];
  const rows = [], warnings = [];
  // The API accepts one breakdown only: date + a platform filter, never
  // date,source_platform. The all-platform series is separately deduplicated.
  for (let offset = 0; offset < sources.length; offset += 3) {
    const batch = sources.slice(offset, offset + 3);
    const results = await Promise.allSettled(batch.map(async source => normalizeDailyUsers(
      await fetchPromaxPages(env, 'user-summary', {
        campaign_id: scope.campaign_id, brand_id: scope.brand_id, start_date: scope.start_date, end_date: scope.end_date,
        breakdown: 'date', fields: 'total_redeems,unique_users,new_users,existing_repeat_users', ...(source ? { source_platform: source } : {}),
      }, request), scope, source ? platforms[source] : '',
    )));
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') rows.push(...result.value);
      else warnings.push(`Data user harian ${batch[i] || 'semua platform'} belum tersedia.`);
    });
  }
  return { rows, warnings };
}
