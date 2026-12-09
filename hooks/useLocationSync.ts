import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import { verificarEAtualizarLocalizacao } from '@/lib/location';
import { ALERTAS_CLIMA_DISPONIVEL } from '@/lib/notifications';

export function useLocationSync() {
  const { user } = useAuth();
  const { status: connectivityStatus } = useConnectivity();
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const connectivityRef = useRef(connectivityStatus);
  const activeUserIdRef = useRef<string | null>(user?.id ?? null);
  const emExecucaoRef = useRef(false);
  const mountedRef = useRef(true);

  const tentarSincronizar = useCallback(async () => {
    const usuarioAlvo = activeUserIdRef.current;
    if (
      !ALERTAS_CLIMA_DISPONIVEL ||
      !mountedRef.current ||
      emExecucaoRef.current ||
      !usuarioAlvo ||
      appStateRef.current !== 'active' ||
      connectivityRef.current !== 'online'
    ) {
      return;
    }

    emExecucaoRef.current = true;
    try {
      await verificarEAtualizarLocalizacao(
        () => mountedRef.current && activeUserIdRef.current === usuarioAlvo,
      );
    } finally {
      emExecucaoRef.current = false;
    }
  }, []);

  useEffect(() => {
    activeUserIdRef.current = user?.id ?? null;
    connectivityRef.current = connectivityStatus;
    void tentarSincronizar();
  }, [user?.id, connectivityStatus, tentarSincronizar]);

  useEffect(() => {
    mountedRef.current = true;

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      appStateRef.current = nextAppState;
      if (nextAppState === 'active') {
        void tentarSincronizar();
      }
    });

    return () => {
      mountedRef.current = false;
      subscription.remove();
    };
  }, [tentarSincronizar]);
}
