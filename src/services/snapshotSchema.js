export const DATASETS = ['rekap', 'usage', 'hpp', 'kuponku', 'kuponkuChannel', 'sms', 'medsos', 'waba', 'summaryKuponku', 'belumAdaReport', 'bakCampaign'];

export function validateSnapshotData(data) {
  if (!data || !DATASETS.every(key => Array.isArray(data[key]))) {
    throw new Error('Data pembaruan tidak lengkap. Data sebelumnya dipertahankan.');
  }
  for (const key of ['outstanding', 'bupot']) {
    if (data[key] !== undefined && !Array.isArray(data[key])) throw new Error('Data Outstanding tidak valid.');
  }
  return data;
}
