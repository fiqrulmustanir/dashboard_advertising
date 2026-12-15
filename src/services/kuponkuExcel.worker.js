import { parseKuponkuExcel } from './parseKuponkuExcel.js';
self.onmessage = ({ data }) => {
  try {
    const rows = parseKuponkuExcel(data, message => self.postMessage({ progress: message }));
    self.postMessage({ rows });
  } catch (error) { self.postMessage({ error: error.message || 'Excel gagal diproses.' }); }
};
