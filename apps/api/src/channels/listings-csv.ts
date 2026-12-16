import type { ChannelListing } from './channel.types';

/** Column names accepted in a Seller Center export saved as CSV, best match first. */
const COLUMNS = {
  sku: ['sku penjual', 'seller sku', 'seller_sku', 'sku', 'sku induk', 'parent sku'],
  stock: ['stok', 'stock', 'kuantitas', 'quantity'],
  title: ['nama produk', 'product name', 'title'],
} as const;
const SEPARATORS = [',', ';', '\t'];
/** Exports put notes above the header row. */
const HEADER_SEARCH_LINES = 10;
const BYTE_ORDER_MARK = 0xfeff;

function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true; // elsewhere it is an inch mark: 12" LP
    else if (ch === sep) { rows[rows.length - 1].push(cell); cell = ''; }
    else if (ch === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (ch !== '\r') cell += ch;
  }
  if (quoted) throw new Error('A quoted cell is never closed: open the file in a spreadsheet and save it as CSV again');
  rows[rows.length - 1].push(cell);
  return rows;
}

const find = (row: string[], names: readonly string[]) =>
  names.map(n => row.findIndex(c => c.trim().toLowerCase() === n)).filter(i => i >= 0);
const isHeader = (row: string[]) => find(row, COLUMNS.sku).length > 0 && find(row, COLUMNS.stock).length > 0;

/** Listings from a file, to check SKUs before the marketplace has approved API access. */
export function listingsFromCsv(file: string): ChannelListing[] {
  const text = file.charCodeAt(0) === BYTE_ORDER_MARK ? file.slice(1) : file;
  const top = text.split('\n', HEADER_SEARCH_LINES).map(l => l.replace(/["\r]/g, ''));
  const sep = SEPARATORS.find(s => top.some(l => isHeader(l.split(s))));
  const rows = sep ? parseCsv(text, sep) : [];
  const headerAt = rows.findIndex(isHeader);
  if (headerAt < 0) {
    throw new Error(`No header row with a SKU column (${COLUMNS.sku.join(', ')}) and a stock column (${COLUMNS.stock.join(', ')})`);
  }
  const skuCols = find(rows[headerAt], COLUMNS.sku);
  const [stockCol] = find(rows[headerAt], COLUMNS.stock);
  const [titleCol = -1] = find(rows[headerAt], COLUMNS.title);
  return rows.flatMap((r, i) => {
    if (i <= headerAt || !r.some(c => c.trim())) return [];
    const row = `row ${i + 1}`;
    const stock = (r[stockCol] ?? '').trim();
    if (!/^\d+$/.test(stock)) throw new Error(`${row}: "${stock}" is not a whole stock number`);
    return [{
      productId: row, skuId: row,
      sellerSku: skuCols.map(c => r[c]?.trim()).find(Boolean) || null,
      title: r[titleCol]?.trim() ?? '',
      stock: Number(stock),
    }];
  });
}
