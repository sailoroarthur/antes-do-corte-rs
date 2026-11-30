# Antes do Corte

Consulta pública de chuva, nível do rio Taquari e avisos da Defesa Civil para Estrela e Lajeado, no Rio Grande do Sul.

[Aplicação pública](https://sailorempresa.github.io/antes-do-corte-rs/) · [Demonstração da cheia de julho, 89,6 s](https://sailorempresa.github.io/antes-do-corte-rs/video.html) · [Painel da estação Estrela](https://sace.sgb.gov.br/niveis/relatorio.php?apenas_grafico=sim&bacia=taquari&pm=1&s=1&sr=2)

## Telas

- **Antes**. Precipitação horária por município, acumulada durante 6, 12, 24 e 48 horas inteiras a partir da próxima hora cheia. Cada valor horário do Open-Meteo corresponde à hora que termina no horário exibido. A previsão hidrológica vem do boletim do SGB e tem a estação e o horário de referência próprios.
- **Durante**. Última leitura da estação oficial Estrela (86879300), horário, idade e publicações recentes da Defesa Civil do RS. O simulador usa o maior horário de fechamento inserido e compara a janela aberta após o aviso com a duração da ação. Todos os horários editáveis pertencem ao mesmo dia.
- **Depois**. Quatro comparações de previsão com antecedência de 6 horas e medição para o mesmo horário na cheia de 22–23 de julho de 2026. Cada comparação vincula seus dois boletins do SGB. A linha do tempo cruza o acionamento do plano, a publicação do alerta, interdições, reaberturas e contagens de pessoas acolhidas. [Registros e fontes em JSON](dist/caso-julho.json)

## Executar localmente

Com Python 3.10+ e Poppler (`pdftotext`), execute na raiz do repositório:

```sh
python3 scripts/collect.py dist/data.json
python3 -m http.server 8000 --directory dist
```

Abra [http://localhost:8000](http://localhost:8000). A coleta pública roda no GitHub Actions duas vezes por hora e conserva a última leitura quando a fonte falha. A interface consulta o Open-Meteo diretamente, com a última coleta como alternativa. A lista de avisos cobre as publicações destacadas pelo portal estadual. Abra o portal oficial para conferir as áreas afetadas e o período de validade.

## Notificações

O fluxo em segundo plano usa webhooks HTTPS para canais institucionais cadastrados e autorizados. A caixa de teste em loopback reprocessa o alerta oficial de Lajeado de 22/07/2026 com relógio histórico. O GitHub Actions registra o horário real do POST e verifica a prevenção de duplicatas. [Configuração e teste](scripts/notifications.md)

## Conferir a versão pública

O teste de navegador usa Playwright para Python e Chromium. Rode `python3 scripts/test-public.py` com as dependências instaladas. Defina `ADC_URL` para testar uma cópia local servida por HTTP. [Comprovante da caixa de teste](https://sailorempresa.github.io/antes-do-corte-rs/caixa.html)
