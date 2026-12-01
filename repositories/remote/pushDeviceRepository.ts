import { supabase } from '@/lib/supabase';
import type {
  DispositivoPush,
  PlataformaDispositivo,
  PushDeviceRepository,
  RegistrarDispositivoInput,
} from '@/repositories/types';
import { userRepository } from './userRepository';

type DispositivoPushRow = {
  id: string;
  expo_push_token: string;
  plataforma: PlataformaDispositivo;
  ativo: boolean;
  created_at: string;
  updated_at: string;
};

function toDispositivoPush(row: DispositivoPushRow): DispositivoPush {
  return {
    id: row.id,
    expoPushToken: row.expo_push_token,
    plataforma: row.plataforma,
    ativo: row.ativo,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

async function exigirUsuarioId(): Promise<number> {
  const usuarioId = await userRepository.currentUsuarioId();
  if (usuarioId === null) throw new Error('Perfil do usuario nao encontrado');
  return usuarioId;
}

export const pushDeviceRepository: PushDeviceRepository = {
  async list(): Promise<DispositivoPush[]> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return [];

    const { data, error } = await supabase
      .from('dispositivos_push')
      .select('id, expo_push_token, plataforma, ativo, created_at, updated_at')
      .eq('user_id', usuarioId)
      .order('updated_at', { ascending: false });

    if (error) throw error;
    return ((data ?? []) as DispositivoPushRow[]).map(toDispositivoPush);
  },

  async register(input: RegistrarDispositivoInput): Promise<DispositivoPush> {
    const token = input.expoPushToken.trim();
    if (!token) throw new Error('Expo Push Token invalido');

    const usuarioId = await exigirUsuarioId();
    const agora = new Date().toISOString();

    const { data, error } = await supabase
      .from('dispositivos_push')
      .upsert(
        {
          user_id: usuarioId,
          expo_push_token: token,
          plataforma: input.plataforma,
          ativo: true,
          updated_at: agora,
        },
        { onConflict: 'user_id,expo_push_token' },
      )
      .select('id, expo_push_token, plataforma, ativo, created_at, updated_at')
      .single<DispositivoPushRow>();

    if (error) throw error;
    return toDispositivoPush(data);
  },

  async deactivateByToken(expoPushToken: string): Promise<void> {
    const token = expoPushToken.trim();
    if (!token) return;

    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return;

    const { error } = await supabase
      .from('dispositivos_push')
      .update({ ativo: false, updated_at: new Date().toISOString() })
      .eq('user_id', usuarioId)
      .eq('expo_push_token', token);

    if (error) throw error;
  },

  async deactivateById(id: string): Promise<void> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return;

    const { error } = await supabase
      .from('dispositivos_push')
      .update({ ativo: false, updated_at: new Date().toISOString() })
      .eq('user_id', usuarioId)
      .eq('id', id);

    if (error) throw error;
  },
};
