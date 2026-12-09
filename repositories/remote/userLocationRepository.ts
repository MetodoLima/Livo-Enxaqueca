import { supabase } from '@/lib/supabase';
import type {
  LocalizacaoUsuario,
  SalvarLocalizacaoInput,
  UserLocationRepository,
} from '@/repositories/types';
import { userRepository } from './userRepository';

type LocalizacaoUsuarioRow = {
  latitude: number;
  longitude: number;
  updated_at: string;
};

function toLocalizacaoUsuario(row: LocalizacaoUsuarioRow): LocalizacaoUsuario {
  return {
    latitude: row.latitude,
    longitude: row.longitude,
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function validarCoordenadas({ latitude, longitude }: SalvarLocalizacaoInput): void {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error('Latitude invalida');
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error('Longitude invalida');
  }
}

async function exigirUsuarioId(): Promise<number> {
  const usuarioId = await userRepository.currentUsuarioId();
  if (usuarioId === null) throw new Error('Perfil do usuario nao encontrado');
  return usuarioId;
}

export const userLocationRepository: UserLocationRepository = {
  async get(): Promise<LocalizacaoUsuario | null> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return null;

    const { data, error } = await supabase
      .from('localizacao_usuario')
      .select('latitude, longitude, updated_at')
      .eq('user_id', usuarioId)
      .maybeSingle<LocalizacaoUsuarioRow>();

    if (error) throw error;
    return data ? toLocalizacaoUsuario(data) : null;
  },

  async save(input: SalvarLocalizacaoInput): Promise<LocalizacaoUsuario> {
    validarCoordenadas(input);
    const usuarioId = await exigirUsuarioId();
    const agora = new Date().toISOString();

    const { data, error } = await supabase
      .from('localizacao_usuario')
      .upsert(
        {
          user_id: usuarioId,
          latitude: input.latitude,
          longitude: input.longitude,
          updated_at: agora,
        },
        { onConflict: 'user_id' },
      )
      .select('latitude, longitude, updated_at')
      .single<LocalizacaoUsuarioRow>();

    if (error) throw error;
    return toLocalizacaoUsuario(data);
  },

  async remove(): Promise<void> {
    const usuarioId = await userRepository.currentUsuarioId();
    if (usuarioId === null) return;

    const { error } = await supabase.from('localizacao_usuario').delete().eq('user_id', usuarioId);
    if (error) throw error;
  },
};
