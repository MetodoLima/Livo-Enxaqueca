import { useEffect, useState, type RefObject } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import LoadingState from '@/components/ui/LoadingState';
import Text from '@/components/ui/Text';
import { useCrisis } from '@/contexts/CrisisContext';
import { useSync } from '@/contexts/SyncContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import { apagarDadosDoAparelho, existeRascunhoDeCrise } from '@/services/deviceWipe';
import { contarPendenciasDeOutrasContas, lerEstadoDaFila } from '@/sync/status';
import { temPerdas, textoDasPerdas, type PerdasNoAparelho } from '@/features/settings/settingsPresentation';

type Etapa = 'conferindo' | 'aviso' | 'confirmar' | 'falhou-ao-conferir';

const TEXTO_DA_CONFIRMACAO =
  'Apaga deste aparelho os registros guardados aqui, a crise em andamento, o rascunho de registro e o PIN do app. Tudo o que já foi sincronizado continua na sua conta e volta quando você entrar de novo. Você vai sair da conta neste aparelho.';

interface WipeDeviceDialogProps {
  visible: boolean;
  userId: string;
  onClose: () => void;
  returnFocusTo?: RefObject<View | null>;
}

export default function WipeDeviceDialog({ visible, userId, onClose, returnFocusTo }: WipeDeviceDialogProps) {
  const { hasActiveCrisis } = useCrisis();
  const { sincronizarAgora, sincronizando } = useSync();
  const { isOnline } = useConnectivity();
  const [etapa, setEtapa] = useState<Etapa>('conferindo');
  const [perdas, setPerdas] = useState<PerdasNoAparelho | null>(null);
  const [apagando, setApagando] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);

  const conferir = async (): Promise<PerdasNoAparelho> => {
    const [fila, deOutrasContas, rascunho] = await Promise.all([
      lerEstadoDaFila(),
      contarPendenciasDeOutrasContas(),
      existeRascunhoDeCrise(),
    ]);
    return { pendentes: fila.pendentes, deOutrasContas, criseEmAndamento: hasActiveCrisis, rascunho };
  };

  useEffect(() => {
    if (!visible) return;
    let ativo = true;
    setEtapa('conferindo');
    setMensagem(null);
    conferir()
      .then((lidas) => {
        if (!ativo) return;
        setPerdas(lidas);
        setEtapa(temPerdas(lidas) ? 'aviso' : 'confirmar');
      })
      .catch(() => {
        if (ativo) setEtapa('falhou-ao-conferir');
      });
    return () => {
      ativo = false;
    };
  }, [visible]);

  const fechar = () => {
    if (!apagando) onClose();
  };

  const sincronizar = async () => {
    setMensagem(null);
    const fila = await sincronizarAgora();
    if (!fila) {
      setMensagem('Não foi possível sincronizar agora. Tente de novo.');
      AccessibilityInfo.announceForAccessibility('Não foi possível sincronizar agora');
      return;
    }
    try {
      const lidas = await conferir();
      setPerdas(lidas);
      if (temPerdas(lidas)) {
        AccessibilityInfo.announceForAccessibility(textoDasPerdas(lidas));
      } else {
        setEtapa('confirmar');
        AccessibilityInfo.announceForAccessibility('Tudo sincronizado');
      }
    } catch {
      setEtapa('falhou-ao-conferir');
    }
  };

  const apagar = async () => {
    if (!isOnline) {
      setMensagem('Sem internet. Conecte-se para apagar os dados deste aparelho.');
      return;
    }
    setMensagem(null);
    setApagando(true);
    try {
      const { saiuDaConta } = await apagarDadosDoAparelho(userId);
      if (!saiuDaConta) {
        setMensagem(
          'Os dados deste aparelho foram apagados, mas não foi possível sair da conta. Verifique a conexão e saia pelo Perfil.',
        );
      }
    } catch {
      setMensagem('Não foi possível apagar os dados agora. Tente de novo.');
    } finally {
      setApagando(false);
    }
  };

  const titulo =
    etapa === 'aviso'
      ? 'Ainda há registros não salvos'
      : etapa === 'falhou-ao-conferir'
        ? 'Não foi possível conferir os registros'
        : 'Apagar os dados deste aparelho?';

  let rodape = null;
  if (etapa === 'aviso' && perdas) {
    rodape =
      perdas.pendentes > 0 ? (
        <View className="flex-row flex-wrap gap-3">
          <Button
            title="Apagar assim"
            variant="ghost"
            onPress={apagar}
            loading={apagando}
            disabled={sincronizando}
            accessibilityHint={sincronizando ? 'Aguarde a sincronização terminar' : undefined}
            className="flex-grow"
          />
          <Button
            title="Sincronizar"
            onPress={sincronizar}
            loading={sincronizando}
            disabled={apagando || !isOnline}
            accessibilityHint={!isOnline ? 'Precisa de internet. Conecte-se para sincronizar' : undefined}
            className="flex-grow"
          />
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-3">
          <Button title="Cancelar" variant="ghost" onPress={fechar} disabled={apagando} className="flex-grow" />
          <Button title="Apagar assim" variant="danger" onPress={apagar} loading={apagando} className="flex-grow" />
        </View>
      );
  } else if (etapa === 'confirmar') {
    rodape = (
      <View className="flex-row flex-wrap gap-3">
        <Button title="Cancelar" variant="ghost" onPress={fechar} disabled={apagando} className="flex-grow" />
        <Button title="Apagar" variant="danger" onPress={apagar} loading={apagando} className="flex-grow" />
      </View>
    );
  } else if (etapa === 'falhou-ao-conferir') {
    rodape = <Button title="Entendi" onPress={fechar} />;
  }

  return (
    <Dialog visible={visible} title={titulo} onClose={fechar} returnFocusTo={returnFocusTo} footer={rodape}>
      <View className="gap-3">
        {etapa === 'conferindo' ? <LoadingState label="Conferindo os registros deste aparelho…" /> : null}
        {etapa === 'aviso' && perdas ? <Text tone="muted">{textoDasPerdas(perdas)}</Text> : null}
        {etapa === 'confirmar' ? <Text tone="muted">{TEXTO_DA_CONFIRMACAO}</Text> : null}
        {etapa === 'falhou-ao-conferir' ? (
          <Text tone="muted">Nada foi apagado. Tente de novo em alguns instantes.</Text>
        ) : null}
        {mensagem ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            {mensagem}
          </Text>
        ) : null}
      </View>
    </Dialog>
  );
}
