const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
const key = value => clean(value).toUpperCase();

// Canonical names supplied by the dashboard owner, including workbook spellings.
const groups = {
  'ALISYA AMRI': ['ALLISYA AMRI', 'Alli'],
  'MUHAMMAD ARDI': ['Ardi', 'Muh Ardi'],
  'DIOM RAICHMADI': ['DIOM RAKHMADI'],
  'FAJAR ARMANDO': [],
  'FANY DEVIAN': [],
  'KURNIANSYAH': ['KUSRANIANSYAH'],
  'NISA': ['MASITOH HAIRUNISA SUKIN'],
  'RICCO PERNANDO': ['Ricco', 'Riko', 'RICCO FERNANDO'],
  'RIKI ARDIANTO': ['Riki'],
  'SUCI WIJAYANTI': ['Suci'],
};
const aliases = new Map(Object.entries(groups).flatMap(([name, variants]) =>
  [name, ...variants].map(alias => [key(alias), name])
));

export function normalizeSalesName(value) {
  const name = clean(value);
  if (!name || /^(?:0+(?:[.,]0+)?|[-–—])$/.test(name)) return '';
  return aliases.get(key(name)) || name;
}
