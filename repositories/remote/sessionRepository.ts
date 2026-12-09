import NetInfo from '@react-native-community/netinfo';
import { isAuthRetryableFetchError, type AuthError } from '@supabase/supabase-js';
import { normalizeConnectivityState } from '@/contexts/ConnectivityContext';
import { desativarTokenPushAtual } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import type { AuthOutcome, ResultadoDeConta, SessionRepository, SignUpOutcome } from '@/repositories/types';
import { userLocationRepository } from './userLocationRepository';

export const sessionRepository: SessionRepository = {
  async signIn(email: string, senha: string): Promise<AuthOutcome> {
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
    return { error: error?.message ?? null };
  },

  async signUp({
    email,
    senha,
    nome,
  }: {
    email: string;
    senha: string;
    nome: string;
  }): Promise<SignUpOutcome> {
    const { data, error } = await supabase.auth.signUp({
      email,
      password: senha,
      options: {
        data: {
          name: nome,
          setupCompleted: false,
        },
      },
    });
    return { error: error?.message ?? null, signedIn: data.session !== null };
  },

  async signOut(): Promise<void> {
    await limparDadosDeAlertaNoServidor();
    await supabase.auth.signOut();
  },

  async markSetupCompleted(): Promise<AuthOutcome> {
    const { error } = await supabase.auth.updateUser({ data: { setupCompleted: true } });
    return { error: error?.message ?? null };
  },

  async alterarSenha(email: string, atual: string, nova: string): Promise<ResultadoDeConta> {
    const confirmacao = await supabase.auth.signInWithPassword({ email, password: atual });
    if (confirmacao.error) return { codigo: codigoDoErro(confirmacao.error) };

    const troca = await supabase.auth.updateUser({ password: nova });
    if (troca.error) return { codigo: codigoDoErro(troca.error) };

    await supabase.auth.signOut({ scope: 'others' }).catch(() => undefined);
    return { codigo: null };
  },

  async sairNesteAparelho(): Promise<ResultadoDeConta> {
    await limparDadosDeAlertaNoServidor();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    return { codigo: error ? codigoDoErro(error) : null };
  },
};

const LIMITE_DA_LIMPEZA_MS = 3000;

async function estaOnline(): Promise<boolean> {
  try {
    return normalizeConnectivityState(await NetInfo.fetch()).isOnline;
  } catch {
    return false;
  }
}

async function limparDadosDeAlertaNoServidor(): Promise<void> {
  if (!(await estaOnline())) return;

  let limite: ReturnType<typeof setTimeout> | undefined;
  const esperaMaxima = new Promise<void>((resolve) => {
    limite = setTimeout(resolve, LIMITE_DA_LIMPEZA_MS);
  });
  const limpeza = Promise.all([
    desativarTokenPushAtual().catch(() => undefined),
    userLocationRepository.remove().catch(() => undefined),
  ]).then(() => undefined);

  await Promise.race([limpeza, esperaMaxima]);
  clearTimeout(limite);
}

function codigoDoErro(erro: AuthError): string {
  if (isAuthRetryableFetchError(erro) || erro.status === 0) return 'rede';
  if (erro.status === 429) return 'over_request_rate_limit';
  return erro.code ?? 'desconhecido';
}
