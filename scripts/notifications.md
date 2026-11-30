# Notificações institucionais

O GitHub Actions consulta o snapshot da Defesa Civil do RS em segundo plano nos minutos 11, 26, 41 e 56 de cada hora. O agendamento pode atrasar. O site é o canal de consulta pública. Os envios usam webhooks HTTPS dos órgãos que autorizaram o recebimento.

## Configuração

1. Configure a variável de repositório `ADC_SNAPSHOT_URL` com a URL HTTPS do `data.json` publicado. O padrão aponta para o GitHub Pages do projeto.
2. Registre apenas destinos institucionais com autorização documentada. Guarde o cadastro no secret de repositório `ADC_CHANNELS_JSON`. Use um ID estável por canal. Exemplo com informação fictícia:

   ```json
   [
     {
       "id": "operacoes-municipio",
       "institution": "Órgão que autorizou o recebimento",
       "authorized": true,
       "url": "https://operacoes.example.org/avisos",
       "bearer": "credencial-ficticia-sem-par"
     }
   ]
   ```

3. O destino recebe POST com `Authorization: Bearer …` e `Idempotency-Key`. O JSON contém `fonte`, `publicadoEm` com fuso, `titulo` e `url` do aviso. Configure o destino para reconhecer a chave de idempotência e retornar HTTP 2xx após aceitar a mensagem.
4. Verifique a integração com o órgão antes de ativar sua entrada. Para revogar, remova a entrada ou altere `authorized` para `false`. Sem o secret ou sem entradas autorizadas, o job termina com zero envios externos.

O filtro exige aviso local da Defesa Civil do RS, link oficial, publicação nas últimas 24 horas e snapshot consultado há até 90 minutos. O registro de reservas na branch `adc-notification-ledger` contém apenas hashes. Cada reserva é persistida antes do POST, com proteção contra concorrência. Uma resposta ambígua deixa a reserva no registro para evitar duplicatas. Nesse caso, confira o recebimento junto ao órgão antes de decidir sobre qualquer reenvio. A marcação de sucesso significa que o webhook devolveu HTTP 2xx.

## Caixa de teste

Atualizações do fluxo ou do script na branch `main` disparam automaticamente um replay do alerta oficial de Lajeado de 22/07/2026 em caixa HTTP de loopback. O relógio do replay é fixado na data histórica, e o comprovante registra a hora real em que a caixa recebeu o POST. O teste reprocessa o mesmo aviso com um novo leitor do registro persistente e exige exatamente um recebimento. O comprovante fica em **Actions › Notificações institucionais › comprovante-caixa-de-teste**. A caixa de teste também pode ser acionada manualmente.

Para repetir localmente:

```sh
python3 scripts/notifications.py sandbox --output /tmp/adc-caixa-de-teste.json
```
