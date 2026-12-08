import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import {
  ALERTAS_CLIMA_DISPONIVEL,
  configurarCanalNotificacoesAndroid,
  consultarPermissaoNotificacao,
  dispositivoSuportaPush,
  sincronizarTokenPushSeRegistrado,
} from '@/lib/notifications';

export function usePushTokenSync() {
  const { user } = useAuth();
  const { status: connectivityStatus } = useConnectivity();
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  const connectivityRef = useRef(connectivityStatus);

  useEffect(() => {
    activeUserIdRef.current = user?.id ?? null;
    connectivityRef.current = connectivityStatus;
  }, [user?.id, connectivityStatus]);

  useEffect(() => {
    const userId = user?.id;
    if (!ALERTAS_CLIMA_DISPONIVEL || !userId || !dispositivoSuportaPush()) return;

    let ativo = true;

    void consultarPermissaoNotificacao().then((status) => {
      if (ativo && status === 'granted') {
        void configurarCanalNotificacoesAndroid();
      }
    });

    const subscription = Notifications.addPushTokenListener(() => {
      if (
        !ativo ||
        activeUserIdRef.current !== userId ||
        connectivityRef.current !== 'online'
      ) {
        return;
      }
      void sincronizarTokenPushSeRegistrado(userId);
    });

    return () => {
      ativo = false;
      subscription.remove();
    };
  }, [user?.id]);
}
