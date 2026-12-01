import * as Location from 'expo-location';
import {
  notificationPreferencesRepository,
  userLocationRepository,
  type LocalizacaoUsuario,
} from '@/repositories';

export const INTERVALO_ATUALIZACAO_LOCALIZACAO_MS = 6 * 60 * 60 * 1000;

export type StatusPermissaoLocalizacao = 'granted' | 'denied' | 'undetermined';

export interface ResultadoSolicitacaoPermissao {
  concedida: boolean;
  status: StatusPermissaoLocalizacao;
  podePerguntarNovamente: boolean;
}

export interface CoordenadasAproximadas {
  latitude: number;
  longitude: number;
}

export type MotivoNaoAtualizacao =
  | 'permissao-negada'
  | 'alerta-desativado'
  | 'ainda-valida'
  | 'indisponivel'
  | 'erro-persistencia';

export type ResultadoAtualizacaoLocalizacao =
  | { atualizada: true; localizacao: LocalizacaoUsuario }
  | { atualizada: false; motivo: MotivoNaoAtualizacao };

function mapearStatus(status: Location.PermissionStatus): StatusPermissaoLocalizacao {
  if (status === Location.PermissionStatus.GRANTED) return 'granted';
  if (status === Location.PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

export function arredondarCoordenada(valor: number): number {
  const arredondado = Math.round(valor * 100) / 100;
  return Object.is(arredondado, -0) ? 0 : arredondado;
}

export function localizacaoPrecisaAtualizar(
  localizacao: LocalizacaoUsuario | null,
  agoraMs = Date.now(),
  intervaloMs = INTERVALO_ATUALIZACAO_LOCALIZACAO_MS,
): boolean {
  if (!localizacao) return true;
  const atualizadaEmMs = Date.parse(localizacao.updatedAt);
  if (!Number.isFinite(atualizadaEmMs)) return true;
  return agoraMs - atualizadaEmMs >= intervaloMs;
}

export async function consultarPermissaoLocalizacao(): Promise<StatusPermissaoLocalizacao> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    return mapearStatus(status);
  } catch {
    return 'undetermined';
  }
}

export async function solicitarPermissaoLocalizacao(): Promise<ResultadoSolicitacaoPermissao> {
  try {
    const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
    const mapeado = mapearStatus(status);
    return {
      concedida: mapeado === 'granted',
      status: mapeado,
      podePerguntarNovamente: canAskAgain,
    };
  } catch {
    return {
      concedida: false,
      status: 'denied',
      podePerguntarNovamente: false,
    };
  }
}

export async function obterLocalizacaoAproximada(): Promise<CoordenadasAproximadas | null> {
  try {
    const permissao = await consultarPermissaoLocalizacao();
    if (permissao !== 'granted') return null;

    const servicoAtivo = await Location.hasServicesEnabledAsync();
    if (!servicoAtivo) return null;

    const posicao = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Low,
    });

    return {
      latitude: arredondarCoordenada(posicao.coords.latitude),
      longitude: arredondarCoordenada(posicao.coords.longitude),
    };
  } catch {
    return null;
  }
}

export async function atualizarLocalizacaoPersistida(
  deveContinuar?: () => boolean,
): Promise<ResultadoAtualizacaoLocalizacao> {
  const permissao = await consultarPermissaoLocalizacao();
  if (permissao !== 'granted') {
    return { atualizada: false, motivo: 'permissao-negada' };
  }

  const coordenadas = await obterLocalizacaoAproximada();
  if (!coordenadas) {
    return { atualizada: false, motivo: 'indisponivel' };
  }

  if (deveContinuar && !deveContinuar()) {
    return { atualizada: false, motivo: 'indisponivel' };
  }

  try {
    const localizacao = await userLocationRepository.save(coordenadas);
    return { atualizada: true, localizacao };
  } catch {
    return { atualizada: false, motivo: 'erro-persistencia' };
  }
}

export async function verificarEAtualizarLocalizacao(
  deveContinuar?: () => boolean,
): Promise<ResultadoAtualizacaoLocalizacao> {
  const permissao = await consultarPermissaoLocalizacao();
  if (permissao !== 'granted') {
    return { atualizada: false, motivo: 'permissao-negada' };
  }

  try {
    const preferencias = await notificationPreferencesRepository.get();
    if (!preferencias?.climaAtivo) {
      return { atualizada: false, motivo: 'alerta-desativado' };
    }

    if (deveContinuar && !deveContinuar()) {
      return { atualizada: false, motivo: 'indisponivel' };
    }

    const atual = await userLocationRepository.get();
    if (!localizacaoPrecisaAtualizar(atual)) {
      return { atualizada: false, motivo: 'ainda-valida' };
    }
  } catch {
    return { atualizada: false, motivo: 'erro-persistencia' };
  }

  return atualizarLocalizacaoPersistida(deveContinuar);
}
