'use strict';

const $ = s => document.querySelector(s);
const money = n => '$ ' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const money2 = n => '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = n => n >= 1e6 ? (n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(Math.round(n));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => d.split('-').reverse().join('/');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALETTE = [1, 2, 3, 4, 5, 6, 7].map(n => `var(--chart-${n})`);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 50000;

let page = 1, pages = 1;
let sales = []; // {id, sold_on, product, category, region, seller, units, unit_price}

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3200);
}

// ---------- Persistencia local (solo en este navegador) ----------
const LS_KEY = 'panel-ventas-demo-v1';
function saveLocal() { try { localStorage.setItem(LS_KEY, JSON.stringify(sales)); } catch (e) { /* sin espacio: seguimos en memoria */ } }
function loadLocal() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    return Array.isArray(s) && s.length ? s : null;
  } catch (e) { return null; }
}
function nextId() { return sales.reduce((m, r) => Math.max(m, r.id), 0) + 1; }

// ---------- Números y fechas (port de Importer.php) ----------
/** Acepta 1234.5, 1234,5, 1.234,50, 1,234.50, "$ 1.200". Devuelve null si no es número. */
function parseNumber(s) {
  s = String(s).replace(/[ $]/g, '').trim();
  if (s === '' || !/^-?[\d.,]+$/.test(s)) return null;
  const dot = s.lastIndexOf('.'), com = s.lastIndexOf(',');
  if (dot !== -1 && com !== -1) {
    if (com > dot) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,50
    else s = s.replace(/,/g, '');                              // 1,234.50
  } else if (com !== -1) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (dot !== -1 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Acepta AAAA-MM-DD, DD/MM/AAAA, DD-MM-AAAA y números de serie de Excel. Devuelve AAAA-MM-DD o null. */
function parseDate(s) {
  s = String(s).trim();
  if (s === '') return null;
  let y, mo, d;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Serial de Excel (días desde 1899-12-30)
    const ts = new Date(Date.UTC(1899, 11, 30) + Math.floor(parseFloat(s)) * 86400000);
    return ts.toISOString().slice(0, 10);
  } else return null;
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------- Lectura de CSV ----------
function detectDelimiter(firstLine) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) if (ch in counts) counts[ch]++;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

/** Parser CSV con comillas y "" como comilla escapada (como fgetcsv de PHP). */
function parseCsvText(text, delim) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (ch !== '\r') field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => !(r.length === 1 && r[0].trim() === ''));
}

/** Lee el archivo como UTF-8 (con o sin BOM) o Latin-1 (típico de Excel viejo). */
async function readCsvFile(file) {
  let buf = new Uint8Array(await file.arrayBuffer());
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) buf = buf.subarray(3);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { text = new TextDecoder('iso-8859-1').decode(buf); }
  const firstLine = text.split('\n', 1)[0] || '';
  const delim = detectDelimiter(firstLine);
  const rows = parseCsvText(text, delim);
  return { rows, delimiter: delim === '\t' ? 'tab' : delim };
}

// ---------- Lectura de XLSX (zip + XML a mano, sin librerías) ----------
async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este navegador no puede leer .xlsx (le falta DecompressionStream). Probá con Chrome, Edge o Firefox actualizados, o importá el archivo como CSV.');
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Descomprime un .zip y devuelve Map(nombre => Uint8Array). Soporta stored y deflate. */
async function unzip(buf) {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  // End of central directory: buscar la firma en los últimos 64 KB
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('El archivo .xlsx no es válido.');
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const files = new Map();
  let totalUncompressed = 0;
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const compSize = view.getUint32(off + 20, true);
    const uncompSize = view.getUint32(off + 24, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nameLen));
    totalUncompressed += uncompSize;
    entries.push({ name, method, compSize, uncompSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  if (totalUncompressed > 100 * 1024 * 1024) throw new Error('El archivo .xlsx es demasiado grande al descomprimirse.');
  for (const e of entries) {
    const lh = e.localOff;
    const dataOff = lh + 30 + view.getUint16(lh + 26, true) + view.getUint16(lh + 28, true);
    const comp = bytes.subarray(dataOff, dataOff + e.compSize);
    files.set(e.name, e.method === 8 ? await inflateRaw(comp) : new Uint8Array(comp));
  }
  return files;
}

function parseXml(bytes, what) {
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error(`El .xlsx tiene XML inválido (${what}).`);
  return doc;
}

function colIndex(ref) {
  const m = /^[A-Z]+/.exec((ref || 'A').toUpperCase());
  let n = 0;
  for (const ch of (m ? m[0] : 'A')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsxFile(file) {
  const files = await unzip(await file.arrayBuffer());
  const shared = [];
  if (files.has('xl/sharedStrings.xml')) {
    const ss = parseXml(files.get('xl/sharedStrings.xml'), 'sharedStrings');
    for (const si of ss.getElementsByTagName('si')) {
      let t = '';
      for (const node of si.getElementsByTagName('t')) t += node.textContent;
      shared.push(t);
    }
  }
  let sheetName = files.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml' : null;
  if (!sheetName) {
    for (const name of files.keys()) {
      if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) { sheetName = name; break; }
    }
  }
  if (!sheetName) throw new Error('No se encontró ninguna hoja en el .xlsx.');
  const sheet = parseXml(files.get(sheetName), 'hoja');
  const rows = [];
  const sheetData = sheet.getElementsByTagName('sheetData')[0];
  if (!sheetData) return { rows, delimiter: null };
  for (const rowEl of sheetData.getElementsByTagName('row')) {
    const cells = [];
    let maxIdx = -1;
    for (const c of rowEl.getElementsByTagName('c')) {
      const idx = colIndex(c.getAttribute('r') || '');
      const type = c.getAttribute('t') || '';
      let val = '';
      if (type === 's') {
        const v = c.getElementsByTagName('v')[0];
        val = shared[+(v ? v.textContent : 0)] ?? '';
      } else if (type === 'inlineStr') {
        const is = c.getElementsByTagName('is')[0];
        val = is ? (is.getElementsByTagName('t')[0]?.textContent ?? '') : '';
      } else {
        const v = c.getElementsByTagName('v')[0];
        val = v ? v.textContent : '';
      }
      cells[idx] = val;
      maxIdx = Math.max(maxIdx, idx);
    }
    const out = [];
    for (let k = 0; k <= maxIdx; k++) out.push(cells[k] ?? '');
    rows.push(out);
    if (rows.length > MAX_ROWS + 1) break;
  }
  return { rows, delimiter: null };
}

// ---------- Importación: encabezados, validación (port de Importer.php) ----------
const ALIASES = {
  date: ['fecha', 'date', 'fecha_venta', 'sold_on', 'dia'],
  product: ['producto', 'product', 'articulo', 'item', 'descripcion'],
  category: ['categoria', 'category', 'rubro', 'familia'],
  region: ['region', 'zona', 'provincia', 'sucursal'],
  seller: ['vendedor', 'vendedora', 'seller', 'salesperson', 'rep'],
  units: ['unidades', 'cantidad', 'units', 'qty', 'quantity', 'cant'],
  unit_price: ['precio', 'precio_unitario', 'unit_price', 'price', 'precio_unit', 'p_unitario'],
};
const REQUIRED = ['date', 'product', 'units', 'unit_price'];
const MAX_ERRORS_SHOWN = 20;

function normHeader(h) {
  h = String(h).trim().toLowerCase();
  h = h.replace(/[áä]/g, 'a').replace(/[éë]/g, 'e').replace(/[íï]/g, 'i')
       .replace(/[óö]/g, 'o').replace(/[úü]/g, 'u').replace(/ñ/g, 'n');
  return h.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function mapHeaders(header) {
  const map = {};
  header.forEach((h, idx) => {
    const n = normHeader(h);
    for (const [field, aliases] of Object.entries(ALIASES)) {
      if (!(field in map) && aliases.includes(n)) map[field] = idx;
    }
  });
  return map;
}

const isEmptyRow = row => row.every(c => String(c).trim() === '');
const cut = (s, n) => String(s).slice(0, n);

/** Devuelve la fila normalizada o un string con el motivo del descarte. */
function validateRow(row, map) {
  const get = f => (f in map) ? String(row[map[f]] ?? '').trim() : '';
  const date = parseDate(get('date'));
  if (date === null) return `fecha inválida: "${cut(get('date'), 30)}"`;
  const product = get('product');
  if (product === '') return 'producto vacío';
  if (product.length > 190) return 'producto demasiado largo';
  const units = parseNumber(get('units'));
  if (units === null || units <= 0 || units > 1000000 || Math.floor(units) !== units) {
    return `unidades inválidas: "${cut(get('units'), 30)}" (debe ser un entero mayor a 0)`;
  }
  const price = parseNumber(get('unit_price'));
  if (price === null || price < 0 || price > 1000000000) {
    return `precio inválido: "${cut(get('unit_price'), 30)}"`;
  }
  return {
    sold_on: date,
    product,
    category: cut(get('category') || 'Sin categoría', 120),
    region: cut(get('region') || 'Sin región', 120),
    seller: cut(get('seller') || 'Sin vendedor', 120),
    units: Math.round(units),
    unit_price: Math.round(price * 100) / 100,
  };
}

/** Procesa las filas ya leídas y las agrega a `sales`. Devuelve el resumen de la importación. */
function importRows(rows, filename, ext, delimiter) {
  if (rows.length < 2) throw new Error('El archivo no tiene datos (necesita encabezado y al menos una fila).');
  if (rows.length - 1 > MAX_ROWS) throw new Error(`El archivo supera el máximo de ${MAX_ROWS.toLocaleString('es-AR')} filas.`);
  const map = mapHeaders(rows[0]);
  const missing = REQUIRED.filter(f => !(f in map));
  if (missing.length) {
    throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}. Se esperan: fecha, producto, unidades y precio (categoría, región y vendedor son opcionales).`);
  }
  let id = nextId(), ok = 0, skipped = 0;
  const errors = [];
  const added = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (isEmptyRow(row)) continue;
    const res = validateRow(row, map);
    if (typeof res === 'string') {
      skipped++;
      if (errors.length < MAX_ERRORS_SHOWN) errors.push({ row: i + 1, reason: res });
      continue;
    }
    added.push({ id: id++, ...res });
    ok++;
  }
  sales = sales.concat(added);
  saveLocal();
  return { filename, format: ext, delimiter, rows_read: ok + skipped, rows_ok: ok, rows_skipped: skipped, errors };
}

async function importFile(file) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`El archivo supera el máximo de ${Math.round(MAX_UPLOAD_BYTES / 1048576)} MB.`);
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'xlsx'].includes(ext)) throw new Error('Formato no soportado. Subí un archivo .csv o .xlsx.');
  const { rows, delimiter } = ext === 'csv' ? await readCsvFile(file) : await readXlsxFile(file);
  return importRows(rows, file.name, ext, delimiter);
}

// ---------- Filtros y resumen (port de api.php) ----------
function currentFilters() {
  return { from: $('#f-from').value, to: $('#f-to').value, region: $('#f-region').value, category: $('#f-category').value };
}

function filteredSales() {
  const f = currentFilters();
  return sales.filter(r =>
    (!f.from || r.sold_on >= f.from) && (!f.to || r.sold_on <= f.to) &&
    (!f.region || r.region === f.region) && (!f.category || r.category === f.category));
}

const round2 = n => Math.round(n * 100) / 100;

function groupBy(rows, key, limit = 0) {
  const acc = new Map();
  for (const r of rows) {
    const k = r[key];
    if (!acc.has(k)) acc.set(k, { name: k, orders: 0, units: 0, revenue: 0 });
    const a = acc.get(k);
    a.orders++; a.units += r.units; a.revenue += r.units * r.unit_price;
  }
  const out = [...acc.values()].map(a => ({ ...a, revenue: round2(a.revenue) })).sort((a, b) => b.revenue - a.revenue);
  return limit ? out.slice(0, limit) : out;
}

function buildSummary(rows) {
  const orders = rows.length;
  const units = rows.reduce((a, r) => a + r.units, 0);
  const revenue = round2(rows.reduce((a, r) => a + r.units * r.unit_price, 0));
  const byMonthMap = new Map();
  for (const r of rows) {
    const m = r.sold_on.slice(0, 7);
    if (!byMonthMap.has(m)) byMonthMap.set(m, { month: m, orders: 0, units: 0, revenue: 0 });
    const a = byMonthMap.get(m);
    a.orders++; a.units += r.units; a.revenue += r.units * r.unit_price;
  }
  const byMonth = [...byMonthMap.values()].map(a => ({ ...a, revenue: round2(a.revenue) })).sort((a, b) => a.month < b.month ? -1 : 1);
  return {
    orders, units, revenue,
    avg_ticket: orders ? round2(revenue / orders) : 0,
    by_month: byMonth,
    by_category: groupBy(rows, 'category'),
    by_region: groupBy(rows, 'region'),
    top_products: groupBy(rows, 'product', 8),
    top_sellers: groupBy(rows, 'seller', 5),
  };
}

function renderFilters() {
  const keep = { region: $('#f-region').value, category: $('#f-category').value };
  const regions = [...new Set(sales.map(r => r.region))].sort();
  const categories = [...new Set(sales.map(r => r.category))].sort();
  $('#f-region').innerHTML = '<option value="">Todas</option>' + regions.map(r => `<option ${r === keep.region ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-category').innerHTML = '<option value="">Todas</option>' + categories.map(r => `<option ${r === keep.category ? 'selected' : ''}>${esc(r)}</option>`).join('');
}

// ---------- Exportación (port de Exporter.php) ----------
/** Neutraliza celdas que empiezan con = + - @ para evitar inyección de fórmulas en Excel. */
function safeCell(v) {
  return (typeof v === 'string' && v !== '' && /^[=+\-@\t\r]/.test(v)) ? "'" + v : v;
}

function csvEscape(v) {
  v = String(safeCell(v) ?? '');
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function exportCsv(rows, filename) {
  const text = '﻿' + rows.map(r => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
  download(new Blob([text], { type: 'text/csv; charset=utf-8' }), filename);
}

// CRC32 para armar el .zip del .xlsx
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Arma un .zip sin compresión (stored) a partir de {nombre: string}. */
function zipStore(filesObj) {
  const encoder = new TextEncoder();
  const names = Object.keys(filesObj);
  const chunks = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = (((now.getFullYear() - 1980) & 0x7F) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const name of names) {
    const data = encoder.encode(filesObj[name]);
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true);
    head.setUint16(6, 0, true); head.setUint16(8, 0, true); // sin compresión
    head.setUint16(10, dosTime, true); head.setUint16(12, dosDate, true);
    head.setUint32(14, crc, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true);
    head.setUint16(26, nameBytes.length, true); head.setUint16(28, 0, true);
    chunks.push(head.buffer, nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(cen.buffer, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, names.length, true); eocd.setUint16(10, names.length, true);
  eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, eocd.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const xmlEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
function colName(i) {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

function exportXlsx(rows, filename, sheetName) {
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
  rows.forEach((r, ri) => {
    xml += `<row r="${ri + 1}">`;
    r.forEach((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      if (typeof v === 'number' && Number.isFinite(v)) xml += `<c r="${ref}"><v>${v}</v></c>`;
      else xml += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(safeCell(String(v ?? '')))}</t></is></c>`;
    });
    xml += '</row>';
  });
  xml += '</sheetData></worksheet>';
  const blob = zipStore({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '</Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
      + '</Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '</Relationships>',
    'xl/worksheets/sheet1.xml': xml,
  });
  download(blob, filename);
}

function doExport(report, format) {
  const rows = filteredSales();
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let data, name, sheet;
  if (report === 'detail') {
    const sorted = [...rows].sort((a, b) => a.sold_on === b.sold_on ? a.id - b.id : (a.sold_on < b.sold_on ? -1 : 1));
    data = [['Fecha', 'Producto', 'Categoría', 'Región', 'Vendedor', 'Unidades', 'Precio unitario', 'Total']];
    for (const r of sorted) data.push([r.sold_on, r.product, r.category, r.region, r.seller, r.units, r.unit_price, round2(r.units * r.unit_price)]);
    name = `ventas-detalle-${stamp}.${format}`; sheet = 'Ventas';
  } else {
    const s = buildSummary(rows);
    data = [['Resumen de ventas'], ['Ventas (operaciones)', s.orders], ['Unidades', s.units],
      ['Facturación', s.revenue], ['Ticket promedio', s.avg_ticket], []];
    const section = (title, items, key) => {
      data.push([title], [key, 'Operaciones', 'Unidades', 'Facturación']);
      for (const i of items) data.push([key === 'Mes' ? i.month : i.name, i.orders, i.units, i.revenue]);
      data.push([]);
    };
    section('Por mes', s.by_month, 'Mes');
    section('Por categoría', s.by_category, 'Categoría');
    section('Por región', s.by_region, 'Región');
    section('Top productos', s.top_products, 'Producto');
    section('Top vendedores', s.top_sellers, 'Vendedor');
    name = `ventas-resumen-${stamp}.${format}`; sheet = 'Resumen';
  }
  if (format === 'csv') exportCsv(data, name); else exportXlsx(data, name, sheet);
  toast('Exportado: ' + name);
}

// ---------- Gráficos (SVG sin librerías, igual que la versión PHP) ----------
function monthChart(data) {
  const W = 640, H = 270, L = 56, B = 30, T = 18, R = 8;
  const max = Math.max(...data.map(d => d.revenue), 1);
  const bw = (W - L - R) / data.length;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + (H - T - B) * (1 - i / 4);
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" class="chart-grid"/><text x="${L - 8}" y="${y + 4}" text-anchor="end" class="chart-axis">${compact(max * i / 4)}</text>`;
  }
  data.forEach((d, i) => {
    const h = (H - T - B) * d.revenue / max, x = L + i * bw + bw * 0.18, w = bw * 0.64, y = H - B - h;
    const [yy, mm] = d.month.split('-');
    g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" class="chart-bar"><title>${MONTHS[+mm - 1]} ${yy}: ${money(d.revenue)}</title></rect>
      <text x="${x + w / 2}" y="${H - 10}" text-anchor="middle" class="chart-axis">${MONTHS[+mm - 1]}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Facturación por mes">${g}</svg>`;
}
function donut(items) {
  const total = items.reduce((a, i) => a + i.revenue, 0) || 1;
  const R = 70, C = 2 * Math.PI * R;
  let off = 0, arcs = '';
  items.forEach((it, i) => {
    const len = C * it.revenue / total;
    arcs += `<circle r="${R}" cx="90" cy="90" fill="none" style="stroke:${PALETTE[i % PALETTE.length]}" stroke-width="30" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 90 90)"><title>${esc(it.name)}: ${money(it.revenue)}</title></circle>`;
    off += len;
  });
  const legend = items.map((it, i) => `<div><span class="dot" style="background:${PALETTE[i % PALETTE.length]}"></span>${esc(it.name)} <strong>${Math.round(it.revenue * 100 / total)}%</strong></div>`).join('');
  return `<svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="Facturación por región">${arcs}</svg><div class="legend">${legend}</div>`;
}
function hbars(items, key = 'revenue') {
  const max = Math.max(...items.map(i => i[key]), 1);
  return items.map(i => `<div class="hbar"><span>${esc(i.name)}</span><strong>${money(i[key])}</strong><div class="track"><i style="width:${Math.round(i[key] / max * 100)}%"></i></div></div>`).join('');
}

// ---------- Render del panel ----------
const PER_PAGE = 12;
function renderSummary(rows) {
  const s = buildSummary(rows);
  const empty = s.orders === 0;
  $('#empty').classList.toggle('hidden', !empty);
  $('#dash').classList.toggle('hidden', empty);
  if (empty) return;
  $('#kpis').innerHTML = [['Facturación', money(s.revenue)], ['Operaciones', s.orders.toLocaleString('es-AR')], ['Unidades', s.units.toLocaleString('es-AR')], ['Ticket promedio', money(s.avg_ticket)]]
    .map(([l, v]) => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div></div>`).join('');
  $('#chart-month').innerHTML = monthChart(s.by_month);
  $('#chart-region').innerHTML = donut(s.by_region);
  $('#chart-category').innerHTML = hbars(s.by_category);
  $('#top-products').innerHTML = hbars(s.top_products);
  $('#top-sellers').innerHTML = s.top_sellers.map(x => `<div class="seller"><div class="n">${esc(x.name)}</div><div class="v">${money(x.revenue)}</div><div class="muted">${x.orders} operaciones</div></div>`).join('');
}
function renderTable(rows) {
  const total = rows.length;
  pages = Math.max(1, Math.ceil(total / PER_PAGE));
  if (page > pages) page = pages;
  const sorted = [...rows].sort((a, b) => a.sold_on === b.sold_on ? b.id - a.id : (a.sold_on < b.sold_on ? 1 : -1));
  const slice = sorted.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  $('#table-count').textContent = total.toLocaleString('es-AR') + ' ventas';
  $('#sales-table').innerHTML = '<thead><tr><th>Fecha</th><th>Producto</th><th>Categoría</th><th>Región</th><th>Vendedor</th><th class="num">Unid.</th><th class="num">Precio</th><th class="num">Total</th></tr></thead><tbody>' +
    slice.map(r => `<tr><td data-label="Fecha">${fmtDate(r.sold_on)}</td><td data-label="Producto">${esc(r.product)}</td><td data-label="Categoría">${esc(r.category)}</td><td data-label="Región">${esc(r.region)}</td><td data-label="Vendedor">${esc(r.seller)}</td><td class="num" data-label="Unid.">${r.units}</td><td class="num" data-label="Precio">${money(r.unit_price)}</td><td class="num" data-label="Total"><strong>${money2(r.units * r.unit_price)}</strong></td></tr>`).join('') + '</tbody>';
  $('#page-info').textContent = `Página ${page} de ${pages}`;
  $('#prev').disabled = page <= 1; $('#next').disabled = page >= pages;
}
function refresh() {
  const rows = filteredSales();
  renderSummary(rows);
  renderTable(rows);
}

// ---------- Eventos ----------
['#f-from', '#f-to', '#f-region', '#f-category'].forEach(s => $(s).addEventListener('change', () => { page = 1; refresh(); }));
$('#f-clear').addEventListener('click', () => { ['#f-from', '#f-to', '#f-region', '#f-category'].forEach(s => $(s).value = ''); page = 1; refresh(); });
$('#prev').addEventListener('click', () => { if (page > 1) { page--; refresh(); } });
$('#next').addEventListener('click', () => { if (page < pages) { page++; refresh(); } });
document.querySelectorAll('[data-export]').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    const [report, format] = a.dataset.export.split('.');
    try { doExport(report, format); } catch (err) { toast(err.message, true); }
  });
});

async function runImport(promise, box) {
  box.innerHTML = '<div class="result warn">Importando…</div>';
  try {
    const r = await promise;
    const cls = r.rows_skipped ? 'warn' : 'ok';
    const errs = r.errors.length ? '<ul>' + r.errors.map(x => `<li>Fila ${x.row}: ${esc(x.reason)}</li>`).join('') + (r.rows_skipped > r.errors.length ? `<li>…y ${r.rows_skipped - r.errors.length} más</li>` : '') + '</ul>' : '';
    box.innerHTML = `<div class="result ${cls}"><strong>${esc(r.filename)}</strong>: ${r.rows_ok} filas importadas, ${r.rows_skipped} descartadas.${errs}</div>`;
    page = 1; renderFilters(); refresh();
    return r;
  } catch (err) {
    box.innerHTML = `<div class="result err">${esc(err.message)}</div>`;
    return null;
  }
}

$('#import-form').addEventListener('submit', e => {
  e.preventDefault();
  const file = $('#file').files[0];
  if (!file) return;
  runImport(importFile(file), $('#import-result')).then(r => { if (r) { $('#file').value = ''; syncFileName(); } });
});

async function loadSampleData() {
  const res = await fetch('ventas-ejemplo.csv');
  if (!res.ok) throw new Error('No se pudo cargar el archivo de ejemplo.');
  const blob = await res.blob();
  const file = new File([blob], 'ventas-ejemplo.csv');
  const { rows, delimiter } = await readCsvFile(file);
  return importRows(rows, 'ventas-ejemplo.csv', 'csv', delimiter);
}

$('#btn-sample').addEventListener('click', () => {
  if (!confirm('Esto reemplaza todos los datos por los de ejemplo. ¿Seguir?')) return;
  sales = []; saveLocal();
  runImport(loadSampleData(), $('#import-result')).then(r => { if (r) toast('Datos de ejemplo restaurados'); });
});
$('#btn-reset').addEventListener('click', () => {
  if (!confirm('¿Borrar todas las ventas importadas?')) return;
  sales = []; saveLocal();
  $('#import-result').innerHTML = '';
  page = 1; renderFilters(); refresh(); toast('Datos borrados');
});

// ---------- Arranque: datos guardados o los de ejemplo ----------
(async function init() {
  const saved = loadLocal();
  if (saved) {
    sales = saved;
    renderFilters(); refresh();
    return;
  }
  try {
    await loadSampleData();
  } catch (e) {
    toast(e.message, true);
  }
  renderFilters(); refresh();
})();

// ---------- Selector de archivo: nombre elegido (el texto nativo del navegador sale en inglés) ----------
function syncFileName() {
  const input = $('#file'), label = $('#file-name');
  label.textContent = input.files && input.files[0] ? input.files[0].name : 'Ningún archivo seleccionado';
}
$('#file').addEventListener('change', syncFileName);
