const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');
const exampleButton = document.getElementById('exampleButton');
const analyzeButton = document.getElementById('analyzeButton');
const status = document.getElementById('status');
const results = document.getElementById('results');

let csvText = '';
let fileName = '';

function parseCSV(text) {
  const rows = [];
  let row = [], value = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(value.trim()); value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(value.trim());
      if (row.some(cell => cell !== '')) rows.push(row);
      row = []; value = '';
    } else value += char;
  }
  row.push(value.trim());
  if (row.some(cell => cell !== '')) rows.push(row);
  return rows;
}

function toObjectRows(rows) {
  if (rows.length < 2) throw new Error('O CSV precisa ter cabeçalhos e pelo menos uma linha de dados.');
  const headers = rows[0].map((h, i) => h || `Coluna ${i + 1}`);
  return {
    headers,
    rows: rows.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row[i] ?? ''])))
  };
}

function toNumber(value) {
  if (typeof value !== 'string') return Number(value);
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(normalized) ? Number(normalized) : NaN;
}

function formatNumber(value) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
}

function analyze(data) {
  const { headers, rows } = data;
  const numericColumns = [];

  headers.forEach(header => {
    const values = rows.map(row => toNumber(row[header])).filter(value => Number.isFinite(value));
    if (values.length >= Math.max(1, rows.length * 0.6)) {
      const sum = values.reduce((a, b) => a + b, 0);
      const sorted = [...values].sort((a, b) => a - b);
      const mean = sum / values.length;
      const median = sorted.length % 2
        ? sorted[Math.floor(sorted.length / 2)]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
      numericColumns.push({ name: header, values, sum, mean, median, min: Math.min(...values), max: Math.max(...values) });
    }
  });

  return { headers, rows, numericColumns };
}

function renderTable(headers, rows) {
  const table = document.getElementById('previewTable');
  table.innerHTML = '<thead><tr>' + headers.map(h => `<th>${escapeHTML(h)}</th>`).join('') + '</tr></thead>';
  table.innerHTML += '<tbody>' + rows.slice(0, 8).map(row =>
    '<tr>' + headers.map(h => `<td>${escapeHTML(row[h])}</td>`).join('') + '</tr>'
  ).join('') + '</tbody>';
}

function escapeHTML(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char]);
}

function runAnalysis() {
  try {
    status.className = 'status';
    status.textContent = 'Processando os dados localmente…';
    const data = analyze(toObjectRows(parseCSV(csvText)));

    const completeRows = data.rows.filter(row => data.headers.every(header => row[header].trim() !== '')).length;
    document.getElementById('kpis').innerHTML = `
      <div class="kpi"><span class="kpi-label">Linhas</span><strong class="kpi-value">${data.rows.length}</strong></div>
      <div class="kpi"><span class="kpi-label">Colunas</span><strong class="kpi-value">${data.headers.length}</strong></div>
      <div class="kpi"><span class="kpi-label">Numéricas</span><strong class="kpi-value">${data.numericColumns.length}</strong></div>
      <div class="kpi"><span class="kpi-label">Completude</span><strong class="kpi-value">${Math.round((completeRows / Math.max(data.rows.length, 1)) * 100)}%</strong></div>`;

    document.getElementById('dataQuality').textContent = completeRows === data.rows.length ? 'Dados completos' : 'Requer atenção';

    const topNumbers = data.numericColumns.slice(0, 3).map(column =>
      `${column.name} (média ${formatNumber(column.mean)}, mínimo ${formatNumber(column.min)}, máximo ${formatNumber(column.max)})`
    );

    document.getElementById('summary').textContent = `A análise encontrou ${data.rows.length} registros distribuídos em ${data.headers.length} colunas. ` +
      (topNumbers.length ? `Os principais indicadores numéricos são: ${topNumbers.join('; ')}.` : 'Não foram detectadas colunas numéricas suficientes para estatísticas automáticas.') +
      ` ${completeRows === data.rows.length ? 'Todos os registros estão completos.' : `${data.rows.length - completeRows} registro(s) possuem pelo menos um campo vazio.`}`;

    document.getElementById('numericAnalysis').innerHTML = data.numericColumns.length
      ? data.numericColumns.map(column => `<div class="metric"><div><span class="metric-name">${escapeHTML(column.name)}</span><div class="metric-values">Soma: ${formatNumber(column.sum)} · Mediana: ${formatNumber(column.median)}</div></div><strong>${formatNumber(column.mean)}</strong></div>`).join('')
      : '<p class="metric-values">Nenhuma coluna numérica identificada.</p>';

    const insights = [];
    if (completeRows < data.rows.length) insights.push(`${data.rows.length - completeRows} linha(s) estão incompletas e podem precisar de revisão.`);
    data.numericColumns.forEach(column => {
      if (column.max === column.min) insights.push(`${column.name} não varia; todos os valores são ${formatNumber(column.min)}.`);
      if (column.values.some(value => value < 0)) insights.push(`${column.name} contém valores negativos que podem indicar devoluções, perdas ou ajustes.`);
    });
    if (!insights.length) insights.push('Nenhuma inconsistência evidente foi encontrada pelos critérios automáticos.');
    document.getElementById('insights').innerHTML = insights.map(text => `<div class="insight">${escapeHTML(text)}</div>`).join('');

    renderTable(data.headers, data.rows);
    results.className = 'results';
    status.className = 'status hidden';
  } catch (error) {
    status.className = 'status';
    status.textContent = error.message;
  }
}

function loadText(text, name) {
  csvText = text; fileName = name;
  status.className = 'status';
  status.textContent = `Arquivo carregado: ${fileName}`;
  analyzeButton.disabled = false;
}

fileInput.addEventListener('change', event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => loadText(reader.result, file.name);
  reader.readAsText(file);
});

dropzone.addEventListener('click', () => fileInput.click());
['dragenter', 'dragover'].forEach(type => dropzone.addEventListener(type, event => { event.preventEvent(); dropzone.classList.add('dragging'); }));
['dragleave', 'drop'].forEach(type => dropzone.addEventListener(type, event => { event.preventDefault(); dropzone.classList.remove('dragging'); }));
dropzone.addEventListener('drop', event => {
  const file = event.dataTransfer.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => loadText(reader.result, file.name);
  reader.readAsText(file);
});

exampleButton.addEventListener('click', async () => {
  try {
    const response = await fetch('exemplo.csv');
    if (!response.ok) throw new Error('Não foi possível carregar o CSV de exemplo.');
    loadText(await response.text(), 'exemplo.csv');
  } catch (error) {
    status.className = 'status'; status.textContent = error.message;
  }
});

analyzeButton.addEventListener('click', runAnalysis);
document.getElementById('themeToggle').addEventListener('click', () => {
  document.body.classList.toggle('dark');
  document.getElementById('themeToggle').textContent = document.body.classList.contains('dark') ? '☾' : '☀';
});
