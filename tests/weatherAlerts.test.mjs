import test from 'node:test';
import assert from 'node:assert/strict';
import {
  agruparUsuariosPorRegiao,
  validarLocalizacaoArmazenada,
} from '../supabase/functions/check-weather-alerts/grouping.ts';
import {
  consultarSensacaoTermicaAtual,
  montarUrlOpenMeteo,
} from '../supabase/functions/check-weather-alerts/openMeteo.ts';
import {
  consultarReceiptsExpo,
  enviarNotificacoesExpo,
  montarMensagemCalor,
} from '../supabase/functions/check-weather-alerts/expoPush.ts';
import { processarConsultasClimaticas } from '../supabase/functions/check-weather-alerts/handler.ts';

function criarDependenciasBase(overrides = {}) {
  const estadoHistorico = new Map();
  const dispositivosDesativados = [];
  let seqId = 1;

  const base = {
    agoraMs: Date.parse('2026-12-01T12:00:00.000Z'),
    limiarSensacaoTermicaC: 35,
    buscarElegiveis: async () => ({
      elegiveis: [],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    buscarDispositivosAtivos: async () => new Map(),
    reservarAlerta: async (userId) => {
      const bloqueado = Array.from(estadoHistorico.values()).some(
        (h) =>
          h.userId === userId &&
          (h.status === 'pendente' || h.status === 'aceito' || h.status === 'entregue'),
      );
      if (bloqueado) return null;
      const id = `alerta-${seqId++}`;
      estadoHistorico.set(id, { id, userId, status: 'pendente', tickets: [], erro: null });
      return id;
    },
    atualizarStatusAlerta: async (id, atualizacao) => {
      const atual = estadoHistorico.get(id);
      if (atual) {
        estadoHistorico.set(id, { ...atual, ...atualizacao });
      }
    },
    desativarDispositivos: async (ids) => {
      dispositivosDesativados.push(...ids);
    },
    buscarAlertasPendentesReceipt: async () => [],
    consultarClima: async () => ({
      ok: true,
      sensacaoTermica: 36,
      consultadoEm: '2026-12-01T12:00:00.000Z',
    }),
    enviarPush: async (itens) => ({
      aceitos: itens.map((item, idx) => ({
        ticketId: `ticket-${idx + 1}`,
        deviceId: item.dispositivo.id,
      })),
      tokensInvalidos: [],
      falhas: [],
    }),
    consultarReceipts: async () => ({}),
  };

  return {
    deps: { ...base, ...overrides },
    estadoHistorico,
    dispositivosDesativados,
  };
}

test('1. montarUrlOpenMeteo consulta exclusivamente current=apparent_temperature', () => {
  const url = new URL(montarUrlOpenMeteo(-3.7, -38.5));
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('current'), 'apparent_temperature');
  assert.equal(url.searchParams.has('hourly'), false);
  assert.equal(url.searchParams.has('daily'), false);
});

test('2. validarLocalizacaoArmazenada e agruparUsuariosPorRegiao funcionam corretamente', () => {
  const agora = Date.parse('2026-12-01T12:00:00.000Z');
  const validade = 24 * 60 * 60 * 1000;

  assert.equal(validarLocalizacaoArmazenada(null, agora, validade).valida, false);
  assert.equal(
    validarLocalizacaoArmazenada(
      { latitude: -3.73, longitude: -38.52, updated_at: '2026-11-30T11:00:00.000Z' },
      agora,
      validade,
    ).motivo,
    'expirada',
  );

  const grupos = agruparUsuariosPorRegiao(
    [
      { userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T10:00:00.000Z' },
      { userId: 2, latitude: -3.74, longitude: -38.54, updatedAt: '2026-12-01T09:00:00.000Z' },
      { userId: 3, latitude: -23.55, longitude: -46.63, updatedAt: '2026-12-01T10:00:00.000Z' },
    ],
    1,
  );
  assert.equal(grupos.length, 2);
  assert.equal(grupos[0].chave, '-3.7,-38.5');
  assert.equal(grupos[1].chave, '-23.5,-46.6');
});

test('3. consultarSensacaoTermicaAtual trata sucesso, HTTP 429 e erro de rede', async () => {
  const ok = await consultarSensacaoTermicaAtual(-3.7, -38.5, async () =>
    new Response(JSON.stringify({ current: { apparent_temperature: 36.4 } }), { status: 200 }),
  );
  assert.equal(ok.ok, true);

  const rateLimit = await consultarSensacaoTermicaAtual(-3.7, -38.5, async () =>
    new Response('Too Many Requests', { status: 429 }),
  );
  assert.equal(rateLimit.ok, false);

  const network = await consultarSensacaoTermicaAtual(-3.7, -38.5, async () => {
    throw new Error('ECONNRESET');
  });
  assert.equal(network.ok, false);
});

test('4. Sensacao termica abaixo do limite (< 35 C) nao envia notificacao', async () => {
  let enviou = false;
  const { deps } = criarDependenciasBase({
    buscarElegiveis: async () => ({
      elegiveis: [{ userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' }],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    consultarClima: async () => ({ ok: true, sensacaoTermica: 34.9, consultadoEm: '2026-12-01T12:00:00.000Z' }),
    enviarPush: async () => {
      enviou = true;
      return { aceitos: [], tokensInvalidos: [], falhas: [] };
    },
  });

  const resumo = await processarConsultasClimaticas(deps);
  assert.equal(enviou, false);
  assert.equal(resumo.totalAlertasEnviados, 0);
  assert.equal(resumo.envios[0].acao, 'abaixo_limiar');
});

test('5. Sensacao termica >= 35 C envia notificacao com conteudo informativo', async () => {
  const mensagensEnviadas = [];
  const { deps, estadoHistorico } = criarDependenciasBase({
    buscarElegiveis: async () => ({
      elegiveis: [{ userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' }],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    buscarDispositivosAtivos: async () =>
      new Map([[1, [{ id: 'dev-1', userId: 1, expoPushToken: 'ExponentPushToken[aaa]' }]]]),
    consultarClima: async () => ({ ok: true, sensacaoTermica: 35, consultadoEm: '2026-12-01T12:00:00.000Z' }),
    enviarPush: async (itens) => {
      mensagensEnviadas.push(...itens.map((i) => i.mensagem));
      return {
        aceitos: [{ ticketId: 't-1', deviceId: 'dev-1' }],
        tokensInvalidos: [],
        falhas: [],
      };
    },
  });

  const resumo = await processarConsultasClimaticas(deps);
  assert.equal(resumo.totalAlertasEnviados, 1);
  assert.equal(resumo.envios[0].acao, 'enviado');
  assert.equal(mensagensEnviadas.length, 1);
  assert.equal(mensagensEnviadas[0].title, 'Atenção ao calor intenso!');
  assert.match(mensagensEnviadas[0].body, /35 °C/);
  assert.equal(estadoHistorico.get('alerta-1')?.status, 'aceito');
});

test('6. Usuario sem token ativo ou bloqueado nas ultimas 24h nao recebe envio', async () => {
  const { deps } = criarDependenciasBase({
    buscarElegiveis: async () => ({
      elegiveis: [
        { userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' },
        { userId: 2, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' },
      ],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    buscarDispositivosAtivos: async () =>
      new Map([[2, [{ id: 'dev-2', userId: 2, expoPushToken: 'ExponentPushToken[bbb]' }]]]),
    reservarAlerta: async (userId) => (userId === 2 ? null : 'alerta-x'),
  });

  const resumo = await processarConsultasClimaticas(deps);
  assert.equal(resumo.totalAlertasEnviados, 0);
  assert.equal(resumo.envios.find((e) => e.userId === 1)?.acao, 'sem_token');
  assert.equal(resumo.envios.find((e) => e.userId === 2)?.acao, 'bloqueado_24h');
});

test('7. Falha em uma regiao ou dispositivo nao interrompe demais regioes e dispositivos', async () => {
  const { deps, dispositivosDesativados } = criarDependenciasBase({
    buscarElegiveis: async () => ({
      elegiveis: [
        { userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' },
        { userId: 2, latitude: -23.55, longitude: -46.63, updatedAt: '2026-12-01T11:00:00.000Z' },
      ],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    consultarClima: async (lat) => {
      if (lat < -10) return { ok: false, erro: 'Timeout Open-Meteo', consultadoEm: '2026-12-01T12:00:00.000Z' };
      return { ok: true, sensacaoTermica: 38.1, consultadoEm: '2026-12-01T12:00:00.000Z' };
    },
    buscarDispositivosAtivos: async () =>
      new Map([
        [
          1,
          [
            { id: 'dev-invalido', userId: 1, expoPushToken: 'ExponentPushToken[dead]' },
            { id: 'dev-valido', userId: 1, expoPushToken: 'ExponentPushToken[live]' },
          ],
        ],
      ]),
    enviarPush: async () => ({
      aceitos: [{ ticketId: 't-live', deviceId: 'dev-valido' }],
      tokensInvalidos: ['dev-invalido'],
      falhas: [{ deviceId: 'dev-invalido', erro: 'DeviceNotRegistered' }],
    }),
  });

  const resumo = await processarConsultasClimaticas(deps);
  assert.equal(resumo.totalAlertasEnviados, 1);
  assert.equal(resumo.envios.find((e) => e.userId === 1)?.acao, 'enviado');
  assert.equal(resumo.envios.find((e) => e.userId === 1)?.ticketsAceitos, 1);
  assert.equal(resumo.envios.find((e) => e.userId === 2)?.acao, 'falha_clima');
  assert.deepEqual(dispositivosDesativados, ['dev-invalido']);
});

test('8. Prevencao de duplicidades em execucoes repetidas ou simultaneas', async () => {
  const { deps } = criarDependenciasBase({
    buscarElegiveis: async () => ({
      elegiveis: [{ userId: 1, latitude: -3.73, longitude: -38.52, updatedAt: '2026-12-01T11:00:00.000Z' }],
      descartadosSemLocalizacao: 0,
      descartadosLocalizacaoExpirada: 0,
    }),
    buscarDispositivosAtivos: async () =>
      new Map([[1, [{ id: 'dev-1', userId: 1, expoPushToken: 'ExponentPushToken[aaa]' }]]]),
    enviarPush: async (itens) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        aceitos: itens.map((i, idx) => ({ ticketId: `t-${idx}`, deviceId: i.dispositivo.id })),
        tokensInvalidos: [],
        falhas: [],
      };
    },
  });

  const [exec1, exec2] = await Promise.all([
    processarConsultasClimaticas(deps),
    processarConsultasClimaticas(deps),
  ]);

  assert.equal(exec1.totalAlertasEnviados + exec2.totalAlertasEnviados, 1);
  const acoes = [exec1.envios[0].acao, exec2.envios[0].acao].sort();
  assert.deepEqual(acoes, ['bloqueado_24h', 'enviado']);
});

test('9. Tickets, receipts e lotes da Expo Push API tratam DeviceNotRegistered e falhas', async () => {
  const baseMsg = montarMensagemCalor(37);
  const itens105 = Array.from({ length: 105 }, (_, idx) => ({
    dispositivo: { id: `dev-${idx}`, userId: 1, expoPushToken: `ExponentPushToken[${idx}]` },
    mensagem: { ...baseMsg, to: `ExponentPushToken[${idx}]` },
  }));

  let chamadasSend = 0;
  const resultadoLote = await enviarNotificacoesExpo(itens105, async (_url, init) => {
    chamadasSend += 1;
    const corpo = JSON.parse(String(init.body));
    const tickets = corpo.map((_, i) =>
      chamadasSend === 1 && i === 0
        ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
        : { status: 'ok', id: `ticket-${chamadasSend}-${i}` },
    );
    return new Response(JSON.stringify({ data: tickets }), { status: 200 });
  });

  assert.equal(chamadasSend, 2);
  assert.equal(resultadoLote.aceitos.length, 104);
  assert.deepEqual(resultadoLote.tokensInvalidos, ['dev-0']);

  const receipts = await consultarReceiptsExpo(['t-ok', 't-dead'], async () =>
    new Response(
      JSON.stringify({
        data: {
          't-ok': { status: 'ok' },
          't-dead': { status: 'error', details: { error: 'DeviceNotRegistered' } },
        },
      }),
      { status: 200 },
    ),
  );
  assert.equal(receipts['t-ok'].status, 'ok');
  assert.equal(receipts['t-dead'].details?.error, 'DeviceNotRegistered');

  const { deps, estadoHistorico, dispositivosDesativados } = criarDependenciasBase({
    buscarAlertasPendentesReceipt: async () => [
      { id: 'hist-ok', tickets: [{ ticketId: 't-ok', deviceId: 'dev-live' }] },
      { id: 'hist-dead', tickets: [{ ticketId: 't-dead', deviceId: 'dev-dead' }] },
    ],
    consultarReceipts: async () => receipts,
  });
  estadoHistorico.set('hist-ok', { id: 'hist-ok', userId: 10, status: 'aceito' });
  estadoHistorico.set('hist-dead', { id: 'hist-dead', userId: 11, status: 'aceito' });

  const resumo = await processarConsultasClimaticas(deps);
  assert.equal(resumo.receipts.alertasVerificados, 2);
  assert.equal(resumo.receipts.confirmadosEntregues, 1);
  assert.equal(resumo.receipts.marcadosFalhos, 1);
  assert.equal(resumo.receipts.tokensDesativados, 1);
  assert.equal(estadoHistorico.get('hist-ok')?.status, 'entregue');
  assert.equal(estadoHistorico.get('hist-dead')?.status, 'falhou');
  assert.deepEqual(dispositivosDesativados, ['dev-dead']);
});
