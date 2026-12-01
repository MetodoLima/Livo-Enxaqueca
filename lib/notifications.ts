import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { pushDeviceRepository } from '@/repositories/remote/pushDeviceRepository';
import type { DispositivoPush, PlataformaDispositivo } from '@/repositories/types';

export const CANAL_ALERTAS_CLIMA_ID = 'alertas-clima';

const CHAVE_TOKEN_PUSH = 'livo.push_token.v1';

export type StatusPermissaoNotificacao = 'granted' | 'denied' | 'undetermined';

export interface ResultadoPermissaoNotificacao {
  concedida: boolean;
  status: StatusPermissaoNotificacao;
  podePerguntarNovamente: boolean;
}

export type MotivoFalhaRegistroPush =
  | 'dispositivo-sem-suporte'
  | 'permissao-negada'
  | 'token-indisponivel'
  | 'erro-persistencia';

export type ResultadoRegistroPush =
  | { registrado: true; dispositivo: DispositivoPush }
  | {
      registrado: false;
      motivo: MotivoFalhaRegistroPush;
      podePerguntarNovamente?: boolean;
    };

type TokenArmazenado = {
  userId: string;
  token: string;
};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function mapearStatus(status: Notifications.PermissionStatus): StatusPermissaoNotificacao {
  if (status === Notifications.PermissionStatus.GRANTED) return 'granted';
  if (status === Notifications.PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

function obterProjectId(): string | null {
  const extraEas = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const projectId = extraEas?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof projectId === 'string' && projectId.trim().length > 0 ? projectId : null;
}

function obterPlataforma(): PlataformaDispositivo {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

async function lerTokenArmazenado(): Promise<TokenArmazenado | null> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_TOKEN_PUSH);
    if (!bruto) return null;
    const salvo = JSON.parse(bruto) as Partial<TokenArmazenado>;
    if (typeof salvo.userId !== 'string' || typeof salvo.token !== 'string') return null;
    if (!salvo.userId || !salvo.token) return null;
    return { userId: salvo.userId, token: salvo.token };
  } catch {
    return null;
  }
}

async function salvarTokenArmazenado(userId: string, token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(CHAVE_TOKEN_PUSH, JSON.stringify({ userId, token }));
  } catch {
  }
}

async function limparTokenArmazenado(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CHAVE_TOKEN_PUSH);
  } catch {
  }
}

export function dispositivoSuportaPush(): boolean {
  return Device.isDevice && (Platform.OS === 'android' || Platform.OS === 'ios');
}

export async function configurarCanalNotificacoesAndroid(): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    await Notifications.setNotificationChannelAsync(CANAL_ALERTAS_CLIMA_ID, {
      name: 'Alertas climáticos',
      description: 'Avisos sobre calor intenso e condições climáticas relevantes',
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
      sound: 'default',
    });
  } catch {
  }
}

export async function consultarPermissaoNotificacao(): Promise<StatusPermissaoNotificacao> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return mapearStatus(status);
  } catch {
    return 'undetermined';
  }
}

export async function solicitarPermissaoNotificacao(): Promise<ResultadoPermissaoNotificacao> {
  try {
    await configurarCanalNotificacoesAndroid();
    const { status, canAskAgain } = await Notifications.requestPermissionsAsync();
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

export async function obterExpoPushToken(): Promise<string | null> {
  if (!dispositivoSuportaPush()) return null;

  const permissao = await consultarPermissaoNotificacao();
  if (permissao !== 'granted') return null;

  const projectId = obterProjectId();
  if (!projectId) return null;

  try {
    await configurarCanalNotificacoesAndroid();
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return typeof data === 'string' && data.trim().length > 0 ? data.trim() : null;
  } catch {
    return null;
  }
}

export async function registrarDispositivoPush(userId: string): Promise<ResultadoRegistroPush> {
  if (!dispositivoSuportaPush()) {
    return { registrado: false, motivo: 'dispositivo-sem-suporte' };
  }

  const permissao = await consultarPermissaoNotificacao();
  if (permissao !== 'granted') {
    return { registrado: false, motivo: 'permissao-negada' };
  }

  const token = await obterExpoPushToken();
  if (!token) {
    return { registrado: false, motivo: 'token-indisponivel' };
  }

  const anterior = await lerTokenArmazenado();
  if (anterior && anterior.userId === userId && anterior.token !== token) {
    await pushDeviceRepository.deactivateByToken(anterior.token).catch(() => undefined);
  }

  try {
    const dispositivo = await pushDeviceRepository.register({
      expoPushToken: token,
      plataforma: obterPlataforma(),
    });
    await salvarTokenArmazenado(userId, token);
    return { registrado: true, dispositivo };
  } catch {
    return { registrado: false, motivo: 'erro-persistencia' };
  }
}

export async function habilitarNotificacoesPush(userId: string): Promise<ResultadoRegistroPush> {
  if (!dispositivoSuportaPush()) {
    return { registrado: false, motivo: 'dispositivo-sem-suporte' };
  }

  const permissao = await solicitarPermissaoNotificacao();
  if (!permissao.concedida) {
    return {
      registrado: false,
      motivo: 'permissao-negada',
      podePerguntarNovamente: permissao.podePerguntarNovamente,
    };
  }

  return registrarDispositivoPush(userId);
}

export async function desativarTokenPushAtual(): Promise<void> {
  const armazenado = await lerTokenArmazenado();
  const token = armazenado?.token ?? (await obterExpoPushToken());

  if (token) {
    await pushDeviceRepository.deactivateByToken(token).catch(() => undefined);
  }

  await limparTokenArmazenado();
}

export async function sincronizarTokenPushSeRegistrado(userId: string): Promise<void> {
  const armazenado = await lerTokenArmazenado();
  if (!armazenado || armazenado.userId !== userId) return;

  await registrarDispositivoPush(userId);
}
