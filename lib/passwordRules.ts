export const TAMANHO_MINIMO_DA_SENHA = 8;

export const DICA_DA_SENHA =
  'Use pelo menos 8 caracteres, com letra maiúscula, minúscula, número e símbolo.';

const REQUISITOS: readonly { falta: string; cumpre: (senha: string) => boolean }[] = [
  { falta: 'pelo menos 8 caracteres', cumpre: (senha) => senha.length >= TAMANHO_MINIMO_DA_SENHA },
  { falta: 'uma letra maiúscula', cumpre: (senha) => /[A-Z]/.test(senha) },
  { falta: 'uma letra minúscula', cumpre: (senha) => /[a-z]/.test(senha) },
  { falta: 'um número', cumpre: (senha) => /\d/.test(senha) },
  { falta: 'um símbolo', cumpre: (senha) => /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(senha) },
];

export function requisitosQueFaltam(senha: string): string[] {
  return REQUISITOS.filter((requisito) => !requisito.cumpre(senha)).map((requisito) => requisito.falta);
}

export function faltamNaSenha(senha: string): string {
  const faltam = requisitosQueFaltam(senha);
  if (faltam.length === 0) return '';
  const lista = faltam.length === 1 ? faltam[0] : `${faltam.slice(0, -1).join(', ')} e ${faltam[faltam.length - 1]}`;
  return `Faltam: ${lista}.`;
}
