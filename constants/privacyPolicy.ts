export interface SecaoDaPolitica {
  titulo: string;
  texto: string;
}

export const POLITICA_DE_PRIVACIDADE: readonly SecaoDaPolitica[] = [
  { titulo: 'O que guardamos', texto: '' },
  { titulo: 'Por que guardamos', texto: '' },
  { titulo: 'Onde os dados ficam', texto: '' },
  { titulo: 'Com quem compartilhamos', texto: '' },
  { titulo: 'Por quanto tempo guardamos', texto: '' },
  { titulo: 'Seus direitos', texto: '' },
];

export const POLITICA_ATUALIZADA_EM = '';

export function politicaPreenchida(secoes: readonly SecaoDaPolitica[] = POLITICA_DE_PRIVACIDADE): boolean {
  return secoes.length > 0 && secoes.every((secao) => secao.titulo.trim() !== '' && secao.texto.trim() !== '');
}
