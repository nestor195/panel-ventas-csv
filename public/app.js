'use strict';

const $ = s => document.querySelector(s);
const money = n => '$ ' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 0 });
const money2 = n => '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = n => n >= 1e6 ? (n / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' mil' : String(Math.round(n));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => d.split('-').reverse().join('/');
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALETTE = [1, 2, 3, 4, 5, 6, 7].map(n => `var(--chart-${n})`);
let page = 1, pages = 1;

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3200);
}
async function api(path, opts) {
  const res = await fetch('/api' + path, opts);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(json.error || 'Error inesperado'); e.data = json; throw e; }
  return json;
}

// ---------- Filtros ----------
function filterQuery(extra = {}) {
  const p = new URLSearchParams();
  const v = { from: $('#f-from').value, to: $('#f-to').value, region: $('#f-region').value, category: $('#f-category').value, ...extra };
  Object.entries(v).forEach(([k, val]) => { if (val) p.set(k, val); });
  return p.toString();
}
async function loadFilters() {
  const f = await api('/filters');
  const keep = { region: $('#f-region').value, category: $('#f-category').value };
  $('#f-region').innerHTML = '<option value="">Todas</option>' + f.regions.map(r => `<option ${r === keep.region ? 'selected' : ''}>${esc(r)}</option>`).join('');
  $('#f-category').innerHTML = '<option value="">Todas</option>' + f.categories.map(r => `<option ${r === keep.category ? 'selected' : ''}>${esc(r)}</option>`).join('');
  return f;
}
['#f-from', '#f-to', '#f-region', '#f-category'].forEach(s => $(s).addEventListener('change', () => { page = 1; refresh().catch(e => toast(e.message, true)); }));
$('#f-clear').addEventListener('click', () => { ['#f-from', '#f-to', '#f-region', '#f-category'].forEach(s => $(s).value = ''); page = 1; refresh().catch(e => toast(e.message, true)); });

function updateExportLinks() {
  document.querySelectorAll('[data-export]').forEach(a => {
    const [report, format] = a.dataset.export.split('.');
    a.href = '/api/export?' + filterQuery({ report, format });
  });
}

// ---------- Gráficos (SVG sin librerías) ----------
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

// ---------- Panel ----------
async function loadSummary() {
  const s = await api('/summary?' + filterQuery());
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
async function loadTable() {
  const d = await api('/sales?' + filterQuery({ page, per: 12 }));
  pages = d.pages;
  $('#table-count').textContent = d.total.toLocaleString('es-AR') + ' ventas';
  $('#sales-table').innerHTML = '<thead><tr><th>Fecha</th><th>Producto</th><th>Categoría</th><th>Región</th><th>Vendedor</th><th class="num">Unid.</th><th class="num">Precio</th><th class="num">Total</th></tr></thead><tbody>' +
    d.rows.map(r => `<tr><td data-label="Fecha">${fmtDate(r.sold_on)}</td><td data-label="Producto">${esc(r.product)}</td><td data-label="Categoría">${esc(r.category)}</td><td data-label="Región">${esc(r.region)}</td><td data-label="Vendedor">${esc(r.seller)}</td><td class="num" data-label="Unid.">${r.units}</td><td class="num" data-label="Precio">${money(r.unit_price)}</td><td class="num" data-label="Total"><strong>${money2(r.total)}</strong></td></tr>`).join('') + '</tbody>';
  $('#page-info').textContent = `Página ${d.page} de ${d.pages}`;
  $('#prev').disabled = d.page <= 1; $('#next').disabled = d.page >= d.pages;
}
$('#prev').addEventListener('click', () => { if (page > 1) { page--; loadTable().catch(e => toast(e.message, true)); } });
$('#next').addEventListener('click', () => { if (page < pages) { page++; loadTable().catch(e => toast(e.message, true)); } });

async function refresh() {
  updateExportLinks();
  await Promise.all([loadSummary(), loadTable()]);
}

// ---------- Importar ----------
$('#import-form').addEventListener('submit', async e => {
  e.preventDefault();
  const file = $('#file').files[0];
  if (!file) return;
  const fd = new FormData(); fd.append('file', file);
  const box = $('#import-result');
  box.innerHTML = '<div class="result warn">Importando…</div>';
  try {
    const r = await api('/import', { method: 'POST', body: fd });
    const cls = r.rows_skipped ? 'warn' : 'ok';
    const errs = r.errors.length ? '<ul>' + r.errors.map(x => `<li>Fila ${x.row}: ${esc(x.reason)}</li>`).join('') + (r.rows_skipped > r.errors.length ? `<li>…y ${r.rows_skipped - r.errors.length} más</li>` : '') + '</ul>' : '';
    box.innerHTML = `<div class="result ${cls}"><strong>${esc(r.filename)}</strong>: ${r.rows_ok} filas importadas, ${r.rows_skipped} descartadas.${errs}</div>`;
    $('#file').value = ''; syncFileName();
    page = 1; await loadFilters(); await refresh();
  } catch (err) {
    box.innerHTML = `<div class="result err">${esc(err.message)}</div>`;
  }
});
$('#btn-sample').addEventListener('click', async () => {
  if (!confirm('Esto reemplaza todos los datos por los de ejemplo. ¿Seguir?')) return;
  try { await api('/reset?sample=1', { method: 'POST' }); $('#import-result').innerHTML = ''; page = 1; await loadFilters(); await refresh(); toast('Datos de ejemplo restaurados'); } catch (e) { toast(e.message, true); }
});
$('#btn-reset').addEventListener('click', async () => {
  if (!confirm('¿Borrar todas las ventas importadas?')) return;
  try { await api('/reset', { method: 'POST' }); $('#import-result').innerHTML = ''; page = 1; await loadFilters(); await refresh(); toast('Datos borrados'); } catch (e) { toast(e.message, true); }
});

loadFilters().then(refresh).catch(e => toast(e.message, true));

// ---------- Selector de archivo: nombre elegido (el texto nativo del navegador sale en inglés) ----------
function syncFileName() {
  const input = $('#file'), label = $('#file-name');
  label.textContent = input.files && input.files[0] ? input.files[0].name : 'Ningún archivo seleccionado';
}
$('#file').addEventListener('change', syncFileName);
