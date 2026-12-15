const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dest = path.join(root, 'public-excel');

if (process.env.VERCEL === '1' || process.env.RENDER === 'true' || process.env.VITE_DATA_MODE === 'remote') {
  console.log('Build remote: Excel tidak disalin ke aset publik.');
  process.exit(0);
}

fs.mkdirSync(dest, { recursive: true });
for (const name of ['data.xlsx', 'data_kuponku.xlsx', 'favicon.svg', 'icons.svg']) {
  const target = path.join(dest, name);
  const src = path.join(root, 'public', name);
  if (!fs.existsSync(target) && fs.existsSync(src)) {
    fs.copyFileSync(src, target);
  }
}

import('./prepareLocalData.js')
  .then(({ prepareLocalData }) => {
    prepareLocalData(dest);
    console.log('Excel lokal, ringkasan Kuponku dan metadata versi siap.');
  })
  .catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
