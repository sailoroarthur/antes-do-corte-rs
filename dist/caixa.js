const target = document.getElementById('receipt');
const date = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium',
});
const make = (type, text) => {
  const element = document.createElement(type);
  element.textContent = text;
  return element;
};
const link = (label, url) => {
  const element = make('a', label);
  element.href = url;
  return element;
};
try {
  const response = await fetch('comprovante.json');
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error();
  const report = await response.json();
  const receipt = report.recebidos[0];
  const technical = make('p', '');
  technical.append(link('JSON original do teste', 'comprovante.json'), ' · ',
    link('Execução automática no GitHub', 'https://github.com/sailorEMPRESA/antes-do-corte-rs/actions/runs/' + report.runId));
  target.replaceChildren(
    make('h2', receipt.mensagem.titulo),
    make('p', 'Publicado pela Defesa Civil RS em ' + date.format(new Date(receipt.mensagem.publicadoEm))),
    make('p', 'O teste recebeu o POST em ' + date.format(new Date(receipt.recebidoEm)) + ' · HTTP ' + receipt.statusHTTP),
    make('p', report.primeiraExecucao.entregues + ' entrega confirmada · ' + report.reprocessamento.duplicatasEvitadas + ' duplicata bloqueada'),
    link('Publicação original da Defesa Civil RS', receipt.mensagem.url),
    technical);
} catch {
  target.replaceChildren(make('p', 'Comprovante ainda indisponível nesta publicação.'));
}
