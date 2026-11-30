import assert from 'node:assert/strict';
import test from 'node:test';
import {
  erroDaTrocaDeSenha,
  momentoDaSincronizacao,
  temPerdas,
  textoDaSincronizacao,
  textoDasPerdas,
  validarTrocaDeSenha,
} from '../features/settings/settingsPresentation.ts';
import { faltamNaSenha, requisitosQueFaltam } from '../lib/passwordRules.ts';

test('the shared password rule lists every missing requirement', () => {
  assert.deepEqual(requisitosQueFaltam('Abcdef1!'), []);
  assert.deepEqual(requisitosQueFaltam(''), [
    'pelo menos 8 caracteres',
    'uma letra maiúscula',
    'uma letra minúscula',
    'um número',
    'um símbolo',
  ]);
  assert.equal(faltamNaSenha('abcdefgh'), 'Faltam: uma letra maiúscula, um número e um símbolo.');
  assert.equal(faltamNaSenha('Abcdefg1'), 'Faltam: um símbolo.');
  assert.equal(faltamNaSenha('Abcdef1!'), '');
});

test('password change uses the signup rule, requires the current password and matching new passwords', () => {
  assert.deepEqual(validarTrocaDeSenha({ atual: '', nova: 'curta', repetida: 'curta' }), {
    atual: 'Digite sua senha atual.',
    nova: 'Faltam: pelo menos 8 caracteres, uma letra maiúscula, um número e um símbolo.',
  });
  assert.deepEqual(validarTrocaDeSenha({ atual: 'Antiga12!', nova: 'novasenha', repetida: 'novasenha' }), {
    nova: 'Faltam: uma letra maiúscula, um número e um símbolo.',
  });
  assert.deepEqual(validarTrocaDeSenha({ atual: 'Antiga12!', nova: 'NovaSenha1!', repetida: 'outra' }), {
    repetida: 'As duas senhas novas não são iguais.',
  });
  assert.deepEqual(validarTrocaDeSenha({ atual: 'Mesma123!', nova: 'Mesma123!', repetida: 'Mesma123!' }), {
    nova: 'A nova senha precisa ser diferente da atual.',
  });
  assert.deepEqual(validarTrocaDeSenha({ atual: 'Antiga12!', nova: 'NovaSenha1!', repetida: 'NovaSenha1!' }), {});
});

test('auth error codes become patient-facing messages on the right field', () => {
  assert.equal(erroDaTrocaDeSenha('invalid_credentials').campo, 'atual');
  assert.equal(erroDaTrocaDeSenha('same_password').campo, 'nova');
  assert.equal(erroDaTrocaDeSenha('weak_password').campo, 'nova');
  assert.equal(erroDaTrocaDeSenha('rede').campo, 'geral');
  const desconhecido = erroDaTrocaDeSenha('unexpected_failure');
  assert.equal(desconhecido.campo, 'geral');
  assert.doesNotMatch(desconhecido.mensagem, /unexpected|failure|error/i);
});

test('sync moment reads today, yesterday or the date', () => {
  const agora = new Date(2026, 10, 30, 18, 0);
  assert.equal(momentoDaSincronizacao(new Date(2026, 10, 30, 14, 32), agora), 'hoje, 14:32');
  assert.equal(momentoDaSincronizacao(new Date(2026, 10, 29, 9, 5), agora), 'ontem, 09:05');
  assert.equal(momentoDaSincronizacao(new Date(2026, 10, 12, 9, 5), agora), '12/11, 09:05');
});

test('sync description covers every state', () => {
  const agora = new Date(2026, 10, 30, 18, 0);
  const base = { online: true, sincronizando: false, pendentes: 0, ultima: new Date(2026, 10, 30, 14, 32), falhou: false };
  assert.equal(textoDaSincronizacao(base, agora), 'Tudo salvo · hoje, 14:32');
  assert.equal(textoDaSincronizacao({ ...base, sincronizando: true }, agora), 'Sincronizando…');
  assert.equal(textoDaSincronizacao({ ...base, pendentes: 2 }, agora), '2 registros só neste aparelho');
  assert.equal(
    textoDaSincronizacao({ ...base, online: false, pendentes: 1 }, agora),
    'Sem internet. 1 registro vai quando você se conectar',
  );
  assert.equal(textoDaSincronizacao({ ...base, falhou: true }, agora), 'Não foi possível sincronizar agora');
  assert.equal(textoDaSincronizacao({ ...base, ultima: null }, agora), 'Ainda não sincronizado');
});

test('the wipe warning names everything that would be lost', () => {
  const nada = { pendentes: 0, deOutrasContas: 0, criseEmAndamento: false, rascunho: false };
  assert.equal(temPerdas(nada), false);
  assert.equal(textoDasPerdas(nada), '');

  assert.equal(
    textoDasPerdas({ ...nada, pendentes: 2, criseEmAndamento: true }),
    '2 registros e a crise em andamento ainda estão só neste aparelho. Sincronize antes de apagar, ou eles serão perdidos. O que não é desta conta ou ainda não terminou não pode ser enviado agora e será apagado.',
  );
  assert.equal(
    textoDasPerdas({ ...nada, pendentes: 1 }),
    '1 registro ainda está só neste aparelho. Sincronize antes de apagar, ou ele será perdido.',
  );
  assert.equal(
    textoDasPerdas({ ...nada, criseEmAndamento: true }),
    'A crise em andamento ainda está só neste aparelho. O que não é desta conta ou ainda não terminou não pode ser enviado agora e será apagado.',
  );
  assert.match(textoDasPerdas({ ...nada, deOutrasContas: 3 }), /^3 registros de outra conta que entrou neste aparelho ainda estão/);
  assert.equal(temPerdas({ ...nada, rascunho: true }), true);
});

test('the privacy policy item only shows when every section has text', async () => {
  const { politicaPreenchida, POLITICA_DE_PRIVACIDADE } = await import('../constants/privacyPolicy.ts');
  assert.equal(politicaPreenchida(POLITICA_DE_PRIVACIDADE.map((secao) => ({ ...secao, texto: '' }))), false);
  assert.equal(politicaPreenchida([{ titulo: 'O que guardamos', texto: 'Texto.' }, { titulo: 'Seus direitos', texto: '  ' }]), false);
  assert.equal(politicaPreenchida([{ titulo: 'O que guardamos', texto: 'Texto.' }]), true);
  assert.equal(politicaPreenchida([]), false);
});
