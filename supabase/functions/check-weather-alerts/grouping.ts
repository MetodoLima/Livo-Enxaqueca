import {
  CASAS_AGRUPAMENTO_GEOGRAFICO,
  VALIDADE_MAXIMA_LOCALIZACAO_MS,
} from './config.ts';
import type { GrupoGeografico, UsuarioLocalizacaoElegivel } from './types.ts';

export type ValidacaoLocalizacao =
  | {
      valida: true;
      latitude: number;
      longitude: number;
      updatedAt: string;
    }
  | {
      valida: false;
      motivo: 'ausente' | 'invalida' | 'expirada';
    };

export function arredondarParaAgrupamento(
  valor: number,
  casas = CASAS_AGRUPAMENTO_GEOGRAFICO,
): number {
  const fator = 10 ** casas;
  const arredondado = Math.round(valor * fator) / fator;
  return Object.is(arredondado, -0) ? 0 : arredondado;
}

export function validarLocalizacaoArmazenada(
  registro: { latitude: unknown; longitude: unknown; updated_at: unknown } | null | undefined,
  agoraMs = Date.now(),
  validadeMs = VALIDADE_MAXIMA_LOCALIZACAO_MS,
): ValidacaoLocalizacao {
  if (!registro) return { valida: false, motivo: 'ausente' };

  const lat = Number(registro.latitude);
  const lon = Number(registro.longitude);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return { valida: false, motivo: 'invalida' };
  }

  if (typeof registro.updated_at !== 'string') {
    return { valida: false, motivo: 'invalida' };
  }

  const updatedAtMs = Date.parse(registro.updated_at);
  if (!Number.isFinite(updatedAtMs)) {
    return { valida: false, motivo: 'invalida' };
  }

  if (agoraMs - updatedAtMs > validadeMs) {
    return { valida: false, motivo: 'expirada' };
  }

  return {
    valida: true,
    latitude: lat,
    longitude: lon,
    updatedAt: new Date(updatedAtMs).toISOString(),
  };
}

export function agruparUsuariosPorRegiao(
  usuarios: UsuarioLocalizacaoElegivel[],
  casas = CASAS_AGRUPAMENTO_GEOGRAFICO,
): GrupoGeografico[] {
  const mapa = new Map<string, GrupoGeografico>();

  for (const usuario of usuarios) {
    const latGrupo = arredondarParaAgrupamento(usuario.latitude, casas);
    const lonGrupo = arredondarParaAgrupamento(usuario.longitude, casas);
    const chave = `${latGrupo.toFixed(casas)},${lonGrupo.toFixed(casas)}`;

    const existente = mapa.get(chave);
    if (existente) {
      existente.usuarios.push(usuario);
    } else {
      mapa.set(chave, {
        chave,
        latitude: latGrupo,
        longitude: lonGrupo,
        usuarios: [usuario],
      });
    }
  }

  return Array.from(mapa.values());
}
