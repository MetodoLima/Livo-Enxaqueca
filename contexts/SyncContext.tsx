import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import { onDadosLocaisMudaram, sincronizar } from '@/sync';
import { FILA_VAZIA, lerEstadoDaFila, lerUltimaSincronizacao, type EstadoDaFila } from '@/sync/status';

type SyncContextType = {
  sincronizando: boolean;
  ultimaAtualizacao: Date | null;
  ultimaSincronizacao: Date | null;
  fila: EstadoDaFila;
  erro: string | null;
  sincronizarAgora: () => Promise<EstadoDaFila | null>;
};

const SyncContext = createContext<SyncContextType>({
  sincronizando: false,
  ultimaAtualizacao: null,
  ultimaSincronizacao: null,
  fila: FILA_VAZIA,
  erro: null,
  sincronizarAgora: async () => null,
});

export const useSync = () => useContext(SyncContext);

export const SyncProvider = ({ children }: { children: React.ReactNode }) => {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();

  const [sincronizando, setSincronizando] = useState(false);
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState<Date | null>(null);
  const [ultimaSincronizacao, setUltimaSincronizacao] = useState<Date | null>(null);
  const [fila, setFila] = useState<EstadoDaFila>(FILA_VAZIA);
  const [erro, setErro] = useState<string | null>(null);

  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const lerEstado = useCallback(async (): Promise<EstadoDaFila> => {
    const [estado, ultima] = await Promise.all([
      lerEstadoDaFila(),
      lerUltimaSincronizacao().catch(() => null),
    ]);
    if (montado.current) {
      setFila(estado);
      setUltimaSincronizacao(ultima);
    }
    return estado;
  }, []);

  const sincronizarAgora = useCallback(async (): Promise<EstadoDaFila | null> => {
    setSincronizando(true);
    setErro(null);
    try {
      await sincronizar();
      return await lerEstado();
    } catch (e: any) {
      if (montado.current) setErro(e?.message ?? 'Erro ao sincronizar com o servidor');
      return null;
    } finally {
      if (montado.current) setSincronizando(false);
    }
  }, [lerEstado]);

  useEffect(() => onDadosLocaisMudaram(() => setUltimaAtualizacao(new Date())), []);

  const usuarioId = user?.id ?? null;
  useEffect(() => {
    if (!usuarioId) {
      setFila(FILA_VAZIA);
      setUltimaSincronizacao(null);
      return;
    }
    lerEstado().catch(() => undefined);
  }, [ultimaAtualizacao, usuarioId, lerEstado]);

  useEffect(() => {
    if (!user || !isOnline) return;
    void sincronizarAgora();
  }, [user, isOnline, sincronizarAgora]);

  return (
    <SyncContext.Provider value={{ sincronizando, ultimaAtualizacao, ultimaSincronizacao, fila, erro, sincronizarAgora }}>
      {children}
    </SyncContext.Provider>
  );
};
