import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Linking } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import {
  atualizarLocalizacaoPersistida,
  solicitarPermissaoLocalizacao,
} from '@/lib/location';
import { ALERTAS_CLIMA_DISPONIVEL, habilitarNotificacoesPush } from '@/lib/notifications';
import { notificationPreferencesRepository, userLocationRepository } from '@/repositories';

export interface WeatherAlertsState {
  climaAtivo: boolean;
  carregando: boolean;
  atualizando: boolean;
  isOnline: boolean;
  erroCarga: string | null;
  aviso: string | null;
  precisaConfiguracoes: boolean;
  recarregar: () => Promise<void>;
  alternar: (ativar: boolean) => Promise<void>;
  abrirConfiguracoes: () => void;
}

export function useWeatherAlerts(): WeatherAlertsState {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const [climaAtivo, setClimaAtivo] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [precisaConfiguracoes, setPrecisaConfiguracoes] = useState(false);

  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  const emOperacaoRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const recarregar = useCallback(async () => {
    const usuarioAlvo = user?.id ?? null;
    activeUserIdRef.current = usuarioAlvo;

    if (!ALERTAS_CLIMA_DISPONIVEL || !usuarioAlvo) {
      setClimaAtivo(false);
      setErroCarga(null);
      setAviso(null);
      setPrecisaConfiguracoes(false);
      setCarregando(false);
      return;
    }

    setCarregando(true);
    setErroCarga(null);
    try {
      const preferencias = await notificationPreferencesRepository.get();
      if (!mountedRef.current || activeUserIdRef.current !== usuarioAlvo) return;
      setClimaAtivo(preferencias?.climaAtivo ?? false);
    } catch {
      if (!mountedRef.current || activeUserIdRef.current !== usuarioAlvo) return;
      setErroCarga('Não foi possível carregar suas preferências de alertas agora.');
    } finally {
      if (mountedRef.current && activeUserIdRef.current === usuarioAlvo) {
        setCarregando(false);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const abrirConfiguracoes = useCallback(() => {
    void Linking.openSettings().catch(() => undefined);
  }, []);

  const alternar = useCallback(
    async (ativar: boolean) => {
      const usuarioAlvo = activeUserIdRef.current;
      if (emOperacaoRef.current || carregando || !usuarioAlvo || !isOnline) return;

      const podeContinuar = () => mountedRef.current && activeUserIdRef.current === usuarioAlvo;

      emOperacaoRef.current = true;
      setAtualizando(true);
      setAviso(null);
      setPrecisaConfiguracoes(false);

      try {
        if (!ativar) {
          const salvo = await notificationPreferencesRepository.setClimaAtivo(false);
          if (!podeContinuar()) return;
          setClimaAtivo(salvo.climaAtivo);
          try {
            await userLocationRepository.remove();
          } catch {
            if (!podeContinuar()) return;
            setAviso(
              'Os alertas foram desativados, mas não foi possível apagar sua localização agora. Desative de novo quando estiver com internet.',
            );
          }
          AccessibilityInfo.announceForAccessibility('Alertas relacionados ao clima desativados');
          return;
        }

        const permLocalizacao = await solicitarPermissaoLocalizacao();
        if (!podeContinuar()) return;
        if (!permLocalizacao.concedida) {
          setClimaAtivo(false);
          setPrecisaConfiguracoes(!permLocalizacao.podePerguntarNovamente);
          setAviso(
            permLocalizacao.podePerguntarNovamente
              ? 'Para ativar os alertas climáticos, permita o acesso à localização aproximada.'
              : 'A permissão de localização foi negada. Libere a localização aproximada nas configurações do aparelho.',
          );
          return;
        }

        const resPush = await habilitarNotificacoesPush(usuarioAlvo);
        if (!podeContinuar()) return;
        if (!resPush.registrado) {
          setClimaAtivo(false);
          if (resPush.motivo === 'dispositivo-sem-suporte') {
            setAviso('Os alertas climáticos não funcionam neste aparelho.');
          } else if (resPush.motivo === 'permissao-negada') {
            const bloqueada = resPush.podePerguntarNovamente === false;
            setPrecisaConfiguracoes(bloqueada);
            setAviso(
              bloqueada
                ? 'A permissão de notificações foi negada. Libere as notificações nas configurações do aparelho.'
                : 'Para receber alertas climáticos, permita o envio de notificações.',
            );
          } else if (resPush.motivo === 'token-indisponivel') {
            setAviso('Não foi possível preparar as notificações deste aparelho agora. Tente de novo em alguns minutos.');
          } else {
            setAviso('Não foi possível ativar as notificações deste aparelho agora. Tente de novo.');
          }
          return;
        }

        const resLocalizacao = await atualizarLocalizacaoPersistida(podeContinuar);
        if (!podeContinuar()) return;
        if (!resLocalizacao.atualizada) {
          setClimaAtivo(false);
          setAviso(
            resLocalizacao.motivo === 'indisponivel'
              ? 'Não foi possível obter sua localização aproximada agora. Verifique se a localização do aparelho está ligada e tente novamente.'
              : 'Não foi possível salvar sua localização agora. Tente novamente.',
          );
          return;
        }

        const salvo = await notificationPreferencesRepository.setClimaAtivo(true);
        if (!podeContinuar()) return;
        setClimaAtivo(salvo.climaAtivo);
        AccessibilityInfo.announceForAccessibility('Alertas relacionados ao clima ativados');
      } catch {
        if (ativar) await userLocationRepository.remove().catch(() => undefined);
        if (!podeContinuar()) return;
        setClimaAtivo(!ativar);
        setAviso(
          ativar
            ? 'Não foi possível ativar os alertas climáticos agora. Tente novamente.'
            : 'Não foi possível desativar os alertas climáticos agora. Tente novamente.',
        );
      } finally {
        emOperacaoRef.current = false;
        if (mountedRef.current) {
          setAtualizando(false);
        }
      }
    },
    [carregando, isOnline],
  );

  return {
    climaAtivo,
    carregando,
    atualizando,
    isOnline,
    erroCarga,
    aviso,
    precisaConfiguracoes,
    recarregar,
    alternar,
    abrirConfiguracoes,
  };
}
