import { faltamNaSenha } from '../../lib/passwordRules.ts';

export type CampoDaSenha = 'atual' | 'nova' | 'repetida';

export interface TrocaDeSenha {
  atual: string;
  nova: string;
  repetida: string;
}

export type ErrosDaSenha = Partial<Record<CampoDaSenha, string>>;

export function validarTrocaDeSenha({ atual, nova, repetida }: TrocaDeSenha): ErrosDaSenha {
  const erros: ErrosDaSenha = {};
  if (!atual) erros.atual = 'Digite sua senha atual.';
  const faltam = faltamNaSenha(nova);
  if (faltam) {
    erros.nova = faltam;
  } else if (nova === atual) {
    erros.nova = 'A nova senha precisa ser diferente da atual.';
  }
  if (!erros.nova && repetida !== nova) erros.repetida = 'As duas senhas novas não são iguais.';
  return erros;
}

export interface ErroDaTroca {
  campo: CampoDaSenha | 'geral';
  mensagem: string;
}

export function erroDaTrocaDeSenha(codigo: string): ErroDaTroca {
  switch (codigo) {
    case 'invalid_credentials':
      return { campo: 'atual', mensagem: 'A senha atual não confere.' };
    case 'same_password':
      return { campo: 'nova', mensagem: 'A nova senha precisa ser diferente da atual.' };
    case 'weak_password':
      return {
        campo: 'nova',
        mensagem: 'Essa senha é fácil de adivinhar. Use uma mais longa, com letras e números.',
      };
    case 'over_request_rate_limit':
      return { campo: 'geral', mensagem: 'Muitas tentativas. Espere alguns minutos e tente de novo.' };
    case 'rede':
      return { campo: 'geral', mensagem: 'Sem conexão com a internet. Conecte-se e tente de novo.' };
    default:
      return { campo: 'geral', mensagem: 'Não foi possível trocar a senha agora. Tente de novo.' };
  }
}

const doisDigitos = (n: number) => String(n).padStart(2, '0');

function mesmoDia(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function momentoDaSincronizacao(data: Date, agora: Date = new Date()): string {
  const hora = `${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}`;
  if (mesmoDia(data, agora)) return `hoje, ${hora}`;
  const ontem = new Date(agora);
  ontem.setDate(agora.getDate() - 1);
  if (mesmoDia(data, ontem)) return `ontem, ${hora}`;
  return `${doisDigitos(data.getDate())}/${doisDigitos(data.getMonth() + 1)}, ${hora}`;
}

const registros = (n: number) => (n === 1 ? '1 registro' : `${n} registros`);

export interface EstadoDaSincronizacao {
  online: boolean;
  sincronizando: boolean;
  pendentes: number;
  ultima: Date | null;
  falhou: boolean;
}

export function textoDaSincronizacao(
  { online, sincronizando, pendentes, ultima, falhou }: EstadoDaSincronizacao,
  agora: Date = new Date(),
): string {
  if (sincronizando) return 'Sincronizando…';
  if (!online) {
    return pendentes > 0
      ? `Sem internet. ${pendentes === 1 ? '1 registro vai' : `${pendentes} registros vão`} quando você se conectar`
      : 'Sem internet';
  }
  if (falhou) return 'Não foi possível sincronizar agora';
  if (pendentes > 0) return `${registros(pendentes)} só neste aparelho`;
  if (!ultima) return 'Ainda não sincronizado';
  return `Tudo salvo · ${momentoDaSincronizacao(ultima, agora)}`;
}

export interface PerdasNoAparelho {
  pendentes: number;
  deOutrasContas: number;
  criseEmAndamento: boolean;
  rascunho: boolean;
}

export function temPerdas({ pendentes, deOutrasContas, criseEmAndamento, rascunho }: PerdasNoAparelho): boolean {
  return pendentes > 0 || deOutrasContas > 0 || criseEmAndamento || rascunho;
}

function juntar(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

export function textoDasPerdas(perdas: PerdasNoAparelho): string {
  const partes: string[] = [];
  if (perdas.pendentes > 0) partes.push(registros(perdas.pendentes));
  if (perdas.deOutrasContas > 0) {
    partes.push(`${registros(perdas.deOutrasContas)} de outra conta que entrou neste aparelho`);
  }
  if (perdas.criseEmAndamento) partes.push('a crise em andamento');
  if (perdas.rascunho) partes.push('um registro de crise não terminado');
  if (partes.length === 0) return '';

  const singular = partes.length === 1 && !(perdas.pendentes > 1 || perdas.deOutrasContas > 1);
  const frase = `${juntar(partes)} ainda ${singular ? 'está' : 'estão'} só neste aparelho.`;
  const inicio = frase.charAt(0).toUpperCase() + frase.slice(1);

  const conselhos: string[] = [];
  if (perdas.pendentes > 0) {
    conselhos.push(
      perdas.pendentes === 1
        ? 'Sincronize antes de apagar, ou ele será perdido.'
        : 'Sincronize antes de apagar, ou eles serão perdidos.',
    );
  }
  if (perdas.deOutrasContas > 0 || perdas.criseEmAndamento || perdas.rascunho) {
    conselhos.push('O que não é desta conta ou ainda não terminou não pode ser enviado agora e será apagado.');
  }
  return [inicio, ...conselhos].join(' ');
}
