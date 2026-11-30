import { loadCase, readingsChart } from './evidencia.js?v=4';

const byId = (id) => document.getElementById(id);
const nav = [...document.querySelectorAll('.nav a')];
const formatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});
const hourFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const number = (value, digits = 1) => value.toLocaleString('pt-BR', {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const date = (value) => formatter.format(new Date(value));
const hour = (value) => hourFormatter.format(new Date(value));
const level = (cm) => number(cm / 100, 2) + ' m';
const official = {
  sgb: 'https://sace.sgb.gov.br/bacia_taquari/ultimo_boletim.php',
  station: 'https://sace.sgb.gov.br/niveis/relatorio.php?apenas_grafico=sim&bacia=taquari&pm=1&s=1&sr=2',
  defesa: 'https://www.defesacivil.rs.gov.br/avisos-e-boletins',
  weather: 'https://open-meteo.com/en/docs',
};
const pages = 'https://sailorempresa.github.io/antes-do-corte-rs/';
const node = (type, content, className) => {
  const element = document.createElement(type);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
};
function link(label, url) {
  const element = node('a', label);
  element.href = url;
  return element;
}
function meta(el, message, label, url) {
  const row = node('p', message, 'meta');
  if (label) row.append(' · ', link(label, url));
  el.append(row);
}

function showScreen(moveFocus) {
  const hash = location.hash.slice(1);
  const id = hash === 'simulador' ? 'durante' : ['antes', 'durante', 'depois'].includes(hash) ? hash : 'antes';
  document.querySelectorAll('.screen').forEach((screen) => { screen.hidden = screen.id !== id; });
  nav.forEach((tab) => {
    if (tab.hash === '#' + id) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  if (id !== 'depois') stopReplay();
  if (moveFocus && hash !== 'conteudo') {
    byId(id + '-title').focus({ preventScroll: true });
    if (hash === 'simulador') byId(hash).scrollIntoView();
    else window.scrollTo(0, 0);
  }
}

async function json(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

const horizons = [6, 12, 24, 48];
const coordinates = [
  { lat: '-29.502', lon: '-51.966' },
  { lat: '-29.467', lon: '-51.961' },
];
let rain;
let localData;
let refreshing = false;
let recentChart;
let renderedSeries;
const openMeteo = 'https://api.open-meteo.com/v1/forecast?latitude=-29.502,-29.467&longitude=-51.966,-51.961&hourly=precipitation&timezone=America%2FSao_Paulo&forecast_days=4&timeformat=unixtime';

function renderRain() {
  const city = byId('city').selectedIndex;
  const entry = rain?.series?.[city];
  const start = Math.ceil(Date.now() / 3600000) * 3600;
  const first = entry?.hourly?.time.findIndex((time) => time === start + 3600) ?? -1;
  const values = first < 0 ? [] : entry.hourly.precipitation.slice(first, first + 48);
  const chart = byId('rain-chart'), axis = byId('rain-axis'), table = byId('rain-table');
  chart.replaceChildren();
  axis.replaceChildren();
  table.replaceChildren();
  byId('rain-totals').replaceChildren(...horizons.map((horizon) => {
    const cell = node('div', 'Próximas ' + horizon + ' h');
    const slice = values.slice(0, horizon);
    const ok = slice.length === horizon && slice.every(Number.isFinite);
    const total = node('strong', ok ? number(slice.reduce((sum, value) => sum + value, 0)) : '—');
    if (ok) total.append(' ', node('small', 'mm'));
    cell.append(total);
    return cell;
  }));
  const line = byId('rain-meta');
  line.replaceChildren(link('Open-Meteo', official.weather));
  if (values.length !== 48) {
    line.append(' · Previsão horária indisponível para esta janela. Tente novamente em alguns minutos.');
    return;
  }
  const max = Math.max(1, ...values.filter(Number.isFinite));
  values.forEach((value, index) => {
    const bar = node('i');
    if (Number.isFinite(value)) bar.style.height = (value / max * 100) + '%';
    else bar.style.visibility = 'hidden';
    bar.title = hour((start + (index + 1) * 3600) * 1000) + ' · ' + (Number.isFinite(value) ? number(value) + ' mm' : 'Sem dado');
    chart.append(bar);
  });
  [0, 12, 24, 36, 48].forEach((offset) => {
    axis.append(node('span', hour((start + offset * 3600) * 1000)));
  });
  const { lat, lon } = coordinates[city];
  line.append(' · Ponto consultado ' + lat.replace('.', ',') + '°, ' + lon.replace('.', ',') + '° · ' +
    (rain.cached ? 'Última coleta ' : 'Consultado ') + date(rain.at) + ' · Janela de ' +
    date(start * 1000) + ' a ' + date((start + 48 * 3600) * 1000) + '. Acumulados a partir da próxima hora cheia.');
  const grid = node('table');
  const head = grid.createTHead().insertRow();
  ['Fim do intervalo', 'Chuva na hora'].forEach((label) => head.append(node('th', label)));
  const body = grid.createTBody();
  values.forEach((value, index) => {
    const row = body.insertRow();
    row.append(node('td', date((start + (index + 1) * 3600) * 1000)),
      node('td', Number.isFinite(value) ? number(value) + ' mm' : 'Sem dado'));
  });
  table.append(grid);
}

function age(value) {
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 0) return 'Horário posterior ao relógio do dispositivo';
  if (minutes < 60) return 'Há ' + minutes + ' min';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return 'Há ' + hours + ' h ' + minutes % 60 + ' min';
  return 'Há ' + Math.floor(hours / 24) + ' d ' + hours % 24 + ' h';
}

function renderOfficial() {
  const { bulletin, measurement, defesa } = localData ?? {};
  const target = byId('forecast');
  target.replaceChildren();
  if (bulletin?.prediction) {
    const { prediction } = bulletin;
    const active = Date.parse(prediction.targetAt) > Date.now();
    target.append(node('strong', level(prediction.cm), 'metric'));
    target.append(node('p', (active ? 'Previsão para ' : 'Horizonte encerrado em ') + date(prediction.targetAt) +
      ' · horizonte de ' + prediction.hours + ' h.', active ? 'callout' : 'callout warn'));
  } else {
    target.append(node('p', bulletin ? 'O último boletim consultado não traz previsão numérica para esta estação.' :
      'Previsão oficial indisponível nesta consulta.'));
  }
  meta(target, bulletin ? 'Referência dos dados ' + date(bulletin.referenceAt) +
    ' · boletim consultado em ' + date(bulletin.checkedAt) : 'Serviço Geológico do Brasil',
  'Boletim do SGB', bulletin?.url ?? official.sgb);
  const overview = byId('overview-level');
  overview.replaceChildren();
  if (measurement) {
    const trend = measurement.trendCm;
    const movement = Number.isFinite(trend) ?
      (trend > 0 ? 'Subiu ' : trend < 0 ? 'Baixou ' : 'Estável · ') + number(Math.abs(trend), 0) + ' cm em 1 h.' : '';
    const threshold = measurement.cm >= 1900 ? 'Inundação' : measurement.cm >= 1700 ? 'Alerta' :
      measurement.cm >= 1500 ? 'Atenção' : 'Abaixo da cota de atenção';
    overview.append(node('strong', level(measurement.cm), 'metric'),
      node('p', threshold + ' · ' + date(measurement.at) + ' · ' + age(measurement.at)));
    if (Date.now() - Date.parse(measurement.at) <= 2 * 3600000 && movement) overview.append(node('p', movement, 'meta'));
    else if (Date.now() - Date.parse(measurement.at) > 2 * 3600000) {
      overview.append(node('p', 'Leitura com mais de duas horas.', 'meta'));
    }
  } else overview.append(node('p', 'Leitura indisponível. Consulte o SACE.'));
  const readings = byId('recent-levels');
  if (measurement?.series?.length >= 2 && measurement.series !== renderedSeries) {
    recentChart?.stop();
    const series = measurement.series;
    renderedSeries = series;
    recentChart = readingsChart(series, 'Série medida pelo SGB nas 24 horas até a última leitura. Tabela de leituras disponível a seguir.', { connect: true });
    const details = node('details');
    details.append(node('summary', 'Ver leituras da estação'));
    const table = node('table');
    const head = table.createTHead().insertRow();
    head.append(node('th', 'Horário (Brasília)'), node('th', 'Cota'));
    const body = table.createTBody();
    [...series].reverse().forEach((row) => body.insertRow().append(node('td', date(row.at)), node('td', level(row.cm))));
    details.append(table);
    readings.replaceChildren(recentChart.frame,
      node('p', 'Janela de 24 horas até ' + date(measurement.at) + '. Trechos sem leitura ficam interrompidos. Referências: alerta 17 m e inundação 19 m.', 'meta'),
      details);
  } else if (!renderedSeries) {
    readings.replaceChildren(node('p', 'Série recente indisponível nesta coleta.'));
  }
  const observed = byId('level');
  observed.replaceChildren();
  if (measurement) {
    const stale = Date.now() - Date.parse(measurement.at) > 2 * 3600000;
    observed.append(node('strong', level(measurement.cm), 'metric'));
    observed.append(node('p', date(measurement.at) + ' · ' + age(measurement.at)));
    if (stale) observed.append(node('p', 'Medição com mais de 2 horas. Consulte o SACE para atualizações.', 'callout warn'));
    meta(observed, 'Cota de inundação na régua · 19,00 m', 'Consultar estação no SACE', official.station);
  } else {
    observed.append(node('p', 'Medição indisponível nesta consulta.'));
    meta(observed, 'Serviço Geológico do Brasil', 'Consultar estação no SACE', official.station);
  }
  const warnings = byId('warnings');
  warnings.replaceChildren();
  if (defesa?.items?.length) {
    const local = defesa.items.filter((item) => item.local);
    warnings.append(node('p', local.length ? 'Publicações recentes com menção local. Confira a abrangência e a validade.' :
      'As publicações mais recentes coletadas não mencionam Estrela ou Lajeado. Confira os avisos vigentes no portal oficial.', 'sub'));
    const list = node('ul', undefined, 'warnings');
    defesa.items.forEach((item) => {
      const row = node('li');
      const time = node('time', date(item.at) + (item.local ? ' · Menção local' : ' · Publicação estadual'));
      time.dateTime = item.at;
      row.append(time, link(item.title, item.url));
      list.append(row);
    });
    warnings.append(list);
  } else {
    warnings.append(node('p', 'A lista de publicações está indisponível nesta consulta.'));
  }
  meta(warnings, defesa ? 'Consulta ao portal em ' + date(defesa.checkedAt) : 'Defesa Civil do Rio Grande do Sul',
    'Ver todos os avisos oficiais', official.defesa);
}

async function updateData() {
  if (refreshing) return;
  refreshing = true;
  const snapshotUrl = location.hostname.endsWith('.chatgpt.site') ? pages + 'data.json' : 'data.json';
  const snapshot = json(snapshotUrl + '?v=' + Math.floor(Date.now() / 300000))
    .catch(() => snapshotUrl === 'data.json' ? null : json('data.json').catch(() => null))
    .then((data) => {
      if (data) localData = data;
      if (data?.rain && (!rain || (rain.cached && Date.parse(data.rain.at) > Date.parse(rain.at)))) {
        rain = { ...data.rain, cached: true };
      }
      renderOfficial();
      if (rain) renderRain();
    });
  const weather = json(openMeteo).then((series) => {
    if (Array.isArray(series) && series.length === coordinates.length &&
      series.every((entry) => Array.isArray(entry.hourly?.precipitation))) {
      rain = { series, at: new Date().toISOString() };
      renderRain();
    }
  }).catch(() => {});
  try {
    await Promise.all([snapshot, weather]);
    renderRain();
  } finally {
    refreshing = false;
  }
}

const closureContainer = byId('routes');
let routeCount = 1;
const mins = (value) => value.split(':').map(Number).reduce((hours, minutes) => hours * 60 + minutes);
const clock = (minutes) => String(Math.floor(minutes / 60) % 24).padStart(2, '0') + 'h' +
  String(minutes % 60).padStart(2, '0') + (minutes >= 1440 ? ' (+1 dia)' : '');

function calculate() {
  const output = byId('result');
  const notice = byId('notice');
  const duration = byId('duration');
  const routes = [...closureContainer.querySelectorAll('input')];
  output.replaceChildren(node('p', 'Janela para concluir a ação'));
  if (!notice.validity.valid || !duration.validity.valid || routes.some((input) => !input.validity.valid)) {
    output.dataset.deficit = 'false';
    output.append(node('p', 'Preencha os horários e informe uma duração inteira de 1 a 1.440 minutos.', 'metric'));
    return;
  }
  const warning = mins(notice.value);
  const closure = Math.max(...routes.map((route) => mins(route.value)));
  const window = Math.max(0, closure - warning);
  const action = duration.valueAsNumber;
  const margin = window - action;
  output.dataset.deficit = String(margin < 0);
  const summary = margin < 0 ? 'Faltam ' + Math.abs(margin) + ' min' :
    margin > 0 ? 'Sobram ' + margin + ' min' : 'Sem margem';
  output.append(node('strong', summary, 'metric'));
  if (closure <= warning) output.append(node('p', 'Todas as passagens já estão fechadas no horário do aviso.'));
  const timeline = node('dl', undefined, 'timeline');
  [['Último fechamento', clock(closure)], ['Janela após o aviso', window + ' min'],
    ['Tempo para agir', action + ' min'], ['Conclusão estimada', clock(warning + action)]].forEach(([label, value]) => {
    const row = node('div');
    row.append(node('dt', label), node('dd', value));
    timeline.append(row);
  });
  output.append(timeline);
}

byId('add-route').addEventListener('click', () => {
  const index = ++routeCount;
  const row = node('div', undefined, 'route');
  const label = node('label', 'Passagem alternativa ' + (index - 1));
  const input = node('input');
  input.type = 'time';
  input.required = true;
  input.value = '09:00';
  label.append(input);
  const remove = node('button', 'Remover');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remover passagem alternativa ' + (index - 1));
  remove.onclick = () => { row.remove(); calculate(); byId('add-route').focus(); };
  row.append(label, remove);
  closureContainer.append(row);
  calculate();
  input.focus();
});
byId('sim-form').addEventListener('input', calculate);
byId('sim-form').addEventListener('submit', (event) => event.preventDefault());
byId('restore-scenario').addEventListener('click', () => {
  [...closureContainer.children].slice(1).forEach((row) => row.remove());
  byId('sim-form').reset();
  routeCount = 1;
  calculate();
});

const archive = 'https://sace.sgb.gov.br/boletins/Taquari/';
const bulletinFiles = [
  '20260722_00-20260722%20-%20012917.pdf',
  '20260722_06-20260722%20-%20073318.pdf',
  '20260722_12-20260722%20-%20132856.pdf',
  '20260722_18-20260722%20-%20193205.pdf',
  '20260723_00-20260723%20-%20011928.pdf',
];
const events = [
  { start: '00h', end: '06h', forecast: 2024, observed: 2013 },
  { start: '06h', end: '12h', forecast: 2407, observed: 2270 },
  { start: '12h', end: '18h', forecast: 2433, observed: 2419 },
  { start: '18h', end: '00h (23/07)', forecast: 2400, observed: 2474 },
];
let replayTimer;
let replayIndex = 0;
function stopReplay() {
  clearInterval(replayTimer);
  replayTimer = undefined;
  byId('play').textContent = 'Reproduzir';
}
function renderReplay(index) {
  replayIndex = index;
  const event = events[index];
  const panel = node('div', undefined, 'replay-panel');
  panel.append(node('strong', '22/07/2026 às ' + event.start + ' → ' + event.end + ' · horizonte de 6 h'));
  const graphic = node('div', undefined, 'compare');
  [['Previsão', event.forecast], ['Medição', event.observed]].forEach(([label, value]) => {
    const row = node('div', undefined, 'compare-row');
    const track = node('div', undefined, 'compare-track');
    track.setAttribute('aria-hidden', 'true');
    const bar = node('i');
    bar.style.width = (value / 2600 * 100) + '%';
    track.append(bar);
    row.append(node('span', label), track, node('strong', level(value)));
    graphic.append(row);
  });
  panel.append(graphic);
  const delta = event.observed - event.forecast;
  panel.append(node('p', 'A medição ficou ' + level(Math.abs(delta)) + (delta < 0 ? ' abaixo' : ' acima') +
    ' da previsão no mesmo horário. Cota de inundação da estação: 19,00 m.'));
  if (event.end === '18h') {
    const notice = node('p', 'Às 18h, a medição ficou 1,19 m acima da cota de 23 m citada no alerta das 08h31. ', 'meta');
    notice.append(link('Alerta da Defesa Civil RS', 'https://www.defesacivil.rs.gov.br/defesa-civil-alerta-cellbroadcast-inundacao-no-rio-taquari-risco-muito-alto-em-lajeado'));
    panel.append(notice);
  }
  const sources = node('p', undefined, 'meta');
  sources.append(link('Boletim da previsão', archive + bulletinFiles[index] + '#page=1'),
    ' · ', link('Boletim da medição', archive + bulletinFiles[index + 1] + '#page=1'));
  panel.append(sources);
  byId('replay').replaceChildren(panel);
  [...byId('replay-steps').children].forEach((button, step) => button.setAttribute('aria-pressed', String(step === index)));
}
events.forEach((event, index) => {
  const button = node('button', event.start + '–' + event.end);
  button.type = 'button';
  button.onclick = () => { stopReplay(); renderReplay(index); };
  byId('replay-steps').append(button);
});
byId('replay-title').textContent = 'Replay da cheia de julho de 2026';
byId('play').addEventListener('click', () => {
  if (replayTimer) { stopReplay(); return; }
  renderReplay(0);
  byId('play').textContent = 'Pausar';
  replayTimer = setInterval(() => {
    if (replayIndex === events.length - 1) stopReplay();
    else renderReplay(replayIndex + 1);
  }, 3500);
});

byId('city').addEventListener('change', renderRain);
window.addEventListener('hashchange', () => showScreen(true));
showScreen(location.hash === '#simulador');
calculate();
renderReplay(0);
updateData();
loadCase();
setInterval(updateData, 5 * 60000);
setInterval(() => { if (localData) renderOfficial(); }, 60000);
