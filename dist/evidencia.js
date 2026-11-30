const dateFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const formatLevel = (cm) => (cm / 100).toFixed(2).replace('.', ',') + ' m';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function sourceLink(source) {
  const node = element('a', source.label);
  node.href = source.url;
  return node;
}

export function readingsChart(points, label, { connect = false, selectedAt } = {}) {
  const frame = element('div', null, 'readings-chart');
  const canvas = element('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  frame.append(canvas);
  const dots = points.map(({ at, cm }) => ({ time: Date.parse(at), cm }));
  const start = dots[0].time;
  const end = dots.at(-1).time;
  const lower = Math.floor(Math.min(1500, ...dots.map(({ cm }) => cm)) / 200) * 200;
  const upper = Math.max(2000, Math.ceil(Math.max(...dots.map(({ cm }) => cm)) / 200) * 200 + 50);
  const draw = () => {
    const width = Math.floor(frame.getBoundingClientRect().width);
    if (!width) return;
    const height = width < 510 ? 184 : 205;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.font = '12px system-ui';
    const x = (time) => 40 + (time - start) / Math.max(1, end - start) * (width - 66);
    const y = (cm) => 14 + (upper - cm) / (upper - lower) * (height - 49);
    for (const [cm, color] of [[lower, '#d9e2ea'], [1700, '#b79c6a'], [1900, '#bd745d']]) {
      const h = y(cm);
      ctx.strokeStyle = color;
      ctx.fillStyle = '#243c52';
      ctx.beginPath();
      ctx.moveTo(40, h);
      ctx.lineTo(width - 14, h);
      ctx.stroke();
      ctx.fillText(cm / 100 + ' m', 2, Math.max(12, h + 4));
    }
    if (connect) {
      ctx.strokeStyle = '#1269a2';
      ctx.lineWidth = 2;
      ctx.beginPath();
      dots.forEach(({ time, cm }, index) => {
        if (!index || time - dots[index - 1].time > 3600000) ctx.moveTo(x(time), y(cm));
        else ctx.lineTo(x(time), y(cm));
      });
      ctx.stroke();
    }
    for (const { time, cm } of dots) {
      ctx.fillStyle = time === Date.parse(selectedAt) ? '#b94623' : '#1269a2';
      ctx.beginPath();
      ctx.arc(x(time), y(cm), connect ? 2.2 : 5, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = '#243c52';
    const marks = width < 510 ? 3 : 5;
    for (let index = 0; index < marks; index++) {
      const time = start + (end - start) * index / (marks - 1);
      ctx.fillText(timeFormat.format(time), x(time) - 15, height - 14);
    }
  };
  const observer = new ResizeObserver(draw);
  observer.observe(frame);
  draw();
  return { frame, stop: () => observer.disconnect() };
}

function timeline(data) {
  const rail = document.getElementById('case-rail');
  const panel = document.getElementById('case-stage');
  const chartPanel = document.getElementById('case-chart');
  const measurements = data.timeline.filter(({ cm }) => cm);
  let oldChart;
  const select = (step) => {
    const event = data.timeline[step];
    [...rail.children].forEach((button, index) => button.setAttribute('aria-pressed', String(index === step)));
    const detail = element('div', null, 'case-evidence');
    detail.append(element('p', event.type + ' · ' + dateFormat.format(Date.parse(event.at)), 'kicker'),
      element('h3', event.short), element('p', event.summary), sourceLink(data.sources[event.source]));
    panel.replaceChildren(detail);
    if (event.cm) panel.append(element('strong', formatLevel(event.cm), 'case-number'));
    if (event.people) panel.append(element('strong', event.people + ' pessoas', 'case-number'));
    oldChart?.stop();
    oldChart = readingsChart(measurements, 'Registros municipais: 17,10 m às 02h30; 19,65 m às 05h30; 21,99 m às 10h.', { selectedAt: event.at });
    chartPanel.replaceChildren(oldChart.frame, element('p', 'Três leituras municipais documentadas em 22/07. Linhas de referência em 17 m (alerta) e 19 m (inundação).', 'meta'));
  };
  for (const [index, event] of data.timeline.entries()) {
    const button = element('button');
    button.type = 'button';
    button.append(element('time', dateFormat.format(Date.parse(event.at))), element('span', event.short));
    button.onclick = () => select(index);
    rail.append(button);
  }
  select(0);

  const duration = document.getElementById('retrospective-minutes');
  const output = document.getElementById('retrospective-result');
  const activation = Date.parse(data.timeline[0].at);
  const flooding = Date.parse(data.timeline[1].at);
  const update = () => {
    if (!duration.validity.valid || !Number.isInteger(duration.valueAsNumber)) {
      output.textContent = 'Informe uma duração inteira de 1 a 1.440 minutos.';
      return;
    }
    const end = activation + duration.valueAsNumber * 60000;
    const delta = (flooding - end) / 60000;
    const result = delta > 0 ? delta + ' min antes do registro de inundação.' :
      delta < 0 ? -delta + ' min depois do registro de inundação.' : 'no mesmo horário do registro de inundação.';
    output.textContent = 'Se a ação começasse às 02h30, terminaria em ' + dateFormat.format(end) + ', ' + result;
  };
  duration.addEventListener('input', update);
  update();
}

function roadReports(data) {
  const reports = document.getElementById('case-roads');
  for (const item of data.roadReports) {
    const article = element('article');
    article.append(element('p', item.day, 'kicker'), element('h3', item.place),
      element('p', item.status), sourceLink(data.sources[item.source]));
    reports.append(article);
  }
  const list = element('ul');
  for (const road of data.roads) list.append(element('li', road));
  document.getElementById('case-city-roads').append(
    list, element('p', 'A Prefeitura divulgou os trechos em 22/07. O informe não traz o minuto de cada interdição.'),
    sourceLink(data.sources.prefeitura22));
}

function audit(data) {
  const panel = document.getElementById('case-audit');
  const entries = [
    ['Destinatários e recebimento', 'A Defesa Civil informou o envio de alertas e mapas a oito municípios, incluindo Estrela e Lajeado. Os registros agregados não confirmam a recepção por aparelho, equipe ou plantão.', 'mapas'],
    ['Responsável e horário', 'A Prefeitura de Lajeado registrou o acionamento do plano às 02h30. O registro público não identifica o encarregado de cada interdição nem o minuto em que ela ocorreu.', 'prefeitura22'],
    ['Evidência de execução', 'O balanço das 09h de 23/07 registra 540 pessoas acolhidas no Parque do Imigrante. É uma contagem agregada de atendimento, publicada pela Prefeitura.', 'prefeitura23'],
  ];
  const list = element('dl', null, 'proof evidence-list');
  for (const [label, evidence, key] of entries) {
    const cell = element('div');
    const description = element('dd', evidence);
    description.append(element('br'), sourceLink(data.sources[key]));
    cell.append(element('dt', label), description);
    list.append(cell);
  }
  panel.append(list);
}

function exposures(data) {
  const parent = document.getElementById('case-exposure');
  const { bands, source } = data.exposure;
  const field = element('label', 'Contar até a faixa de ', 'exposure-label');
  const select = element('select');
  for (const band of bands) {
    const option = element('option', band.m + ' m');
    option.value = band.m;
    select.append(option);
  }
  select.value = '23';
  field.append(select);
  const result = element('p', '', 'exposure-result');
  result.setAttribute('aria-live', 'polite');
  const update = () => {
    const selected = Number(select.value);
    const total = bands.filter(({ m }) => m <= selected).reduce((sum, { properties }) => sum + properties, 0);
    result.replaceChildren(element('strong', total + ' imóveis'), ' cadastrados nas faixas de 19 a ' + selected + ' m');
  };
  select.addEventListener('change', update);
  update();
  const table = element('table');
  const header = table.createTHead().insertRow();
  header.append(element('th', 'Faixa'), element('th', 'Imóveis no levantamento'));
  const rows = table.createTBody();
  for (const band of bands) rows.insertRow().append(element('td', band.m + ' m'), element('td', band.properties));
  const breakdown = element('details');
  breakdown.append(element('summary', 'Ver valores por faixa'), table);
  parent.append(field, result, sourceLink(data.sources[source]), breakdown);
}

export async function loadCase() {
  try {
    const response = await fetch('caso-julho.json');
    if (!response.ok) throw new Error('Caso indisponível');
    const data = await response.json();
    timeline(data);
    roadReports(data);
    audit(data);
    exposures(data);
  } catch {
    document.getElementById('case-stage').replaceChildren(
      element('p', 'Os registros não carregaram. Recarregue a página para tentar novamente.'));
  }
}
