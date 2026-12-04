import Constants from 'expo-constants';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  CircleCheck,
  CircleHelp,
  FileText,
  Info,
  Lock,
  Mail,
  RefreshCw,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Linking, Platform, View } from 'react-native';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import IconButton from '@/components/ui/IconButton';
import MenuItem from '@/components/ui/MenuItem';
import Notice from '@/components/ui/Notice';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { EMAIL_DA_EQUIPE } from '@/constants/contact';
import { politicaPreenchida } from '@/constants/privacyPolicy';
import { useAuth } from '@/contexts/AuthContext';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { useSync } from '@/contexts/SyncContext';
import WipeDeviceDialog from '@/features/settings/components/WipeDeviceDialog';
import { textoDaSincronizacao } from '@/features/settings/settingsPresentation';
import { useConnectivity } from '@/hooks/useConnectivity';

const DICA_SEM_INTERNET = 'Precisa de internet. Conecte-se para usar esta opção';

function TituloDaSecao({ children }: { children: string }) {
  return (
    <Text variant="caption" weight="semibold" tone="muted" accessibilityRole="header" className="mt-2">
      {children}
    </Text>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const { aviso } = useLocalSearchParams<{ aviso?: string }>();
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const { fila, sincronizando, ultimaSincronizacao, erro, sincronizarAgora } = useSync();
  const { roles } = useColorPalette();
  const [apagandoDados, setApagandoDados] = useState(false);
  const [semAppDeEmail, setSemAppDeEmail] = useState(false);
  const apagarRef = useRef<View>(null);
  const contatoRef = useRef<View>(null);

  const senhaAlterada = aviso === 'senha-alterada';
  const versao = Constants.expoConfig?.version ?? 'Não disponível';

  useEffect(() => {
    if (senhaAlterada) AccessibilityInfo.announceForAccessibility('Senha alterada');
  }, [senhaAlterada]);

  const sincronizar = async () => {
    const resultado = await sincronizarAgora();
    if (!resultado) {
      AccessibilityInfo.announceForAccessibility('Não foi possível sincronizar agora');
    } else if (resultado.pendentes > 0) {
      AccessibilityInfo.announceForAccessibility(
        `${resultado.pendentes === 1 ? '1 registro continua' : `${resultado.pendentes} registros continuam`} só neste aparelho`,
      );
    } else {
      AccessibilityInfo.announceForAccessibility('Tudo salvo');
    }
  };

  const falarComAEquipe = async () => {
    if (!EMAIL_DA_EQUIPE) return;
    const assunto = encodeURIComponent('Livo · Fale com a equipe');
    const corpo = encodeURIComponent(`\n\n—\nVersão do app: ${versao}\nSistema: ${Platform.OS} ${Platform.Version}`);
    const url = `mailto:${EMAIL_DA_EQUIPE}?subject=${assunto}&body=${corpo}`;
    try {
      await Linking.openURL(url);
    } catch {
      setSemAppDeEmail(true);
    }
  };

  const descricaoDaSincronizacao = textoDaSincronizacao({
    online: isOnline,
    sincronizando,
    pendentes: fila.pendentes,
    ultima: ultimaSincronizacao,
    falhou: erro !== null,
  });

  const botaoDeSincronizar = sincronizando ? (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Sincronizando"
      className="h-12 w-12 items-center justify-center"
    >
      <ActivityIndicator color={roles.primary} />
    </View>
  ) : (
    <IconButton
      icon={RefreshCw}
      tone="primary"
      accessibilityLabel="Sincronizar agora"
      accessibilityHint={isOnline ? undefined : DICA_SEM_INTERNET}
      disabled={!isOnline}
      onPress={sincronizar}
    />
  );

  return (
    <Screen scroll>
      <ScreenHeader title="Configurações" onBack={() => router.back()} />

      <View className="gap-4">
        {senhaAlterada ? (
          <Notice icon={CircleCheck} tone="success">
            Senha alterada. Você continua conectado neste aparelho.
          </Notice>
        ) : null}

        {!isOnline ? (
          <Notice icon={WifiOff} tone="attention">
            Sem internet. Alterar senha, sincronizar e apagar os dados voltam quando você se conectar.
          </Notice>
        ) : null}

        <TituloDaSecao>Conta</TituloDaSecao>
        <MenuItem icon={Mail} label="E-mail" description={user?.email ?? 'Não disponível'} />
        <MenuItem
          icon={Lock}
          label="Alterar senha"
          description="Pede a senha atual"
          onPress={() => router.push('/settings/password')}
          disabled={!isOnline}
          disabledHint={DICA_SEM_INTERNET}
        />
        <MenuItem icon={Trash2} label="Excluir conta" description="Apaga a conta e todos os registros" comingSoon />

        <TituloDaSecao>Dados e privacidade</TituloDaSecao>
        <MenuItem
          icon={RefreshCw}
          label="Sincronização"
          description={descricaoDaSincronizacao}
          action={botaoDeSincronizar}
        />
        <MenuItem
          ref={apagarRef}
          icon={Smartphone}
          label="Apagar dados deste aparelho"
          description="Seus registros continuam na conta"
          onPress={() => setApagandoDados(true)}
          disabled={!isOnline}
          disabledHint={DICA_SEM_INTERNET}
        />
        {politicaPreenchida() ? (
          <MenuItem
            icon={FileText}
            label="Política de privacidade"
            description="O que guardamos e por quê"
            onPress={() => router.push('/settings/privacy')}
          />
        ) : null}

        <TituloDaSecao>Sobre</TituloDaSecao>
        <MenuItem icon={Info} label="Versão do app" description={versao} />
        <MenuItem
          ref={contatoRef}
          icon={CircleHelp}
          label="Fale com a equipe"
          description="Dúvidas e sugestões"
          onPress={EMAIL_DA_EQUIPE ? falarComAEquipe : undefined}
          comingSoon={!EMAIL_DA_EQUIPE}
        />
      </View>

      {user ? (
        <WipeDeviceDialog
          visible={apagandoDados}
          userId={user.id}
          onClose={() => setApagandoDados(false)}
          returnFocusTo={apagarRef}
        />
      ) : null}

      <Dialog
        visible={semAppDeEmail}
        title="Nenhum app de e-mail encontrado"
        onClose={() => setSemAppDeEmail(false)}
        returnFocusTo={contatoRef}
        footer={<Button title="Entendi" onPress={() => setSemAppDeEmail(false)} />}
      >
        <Text tone="muted">{`Escreva para ${EMAIL_DA_EQUIPE ?? ''} pelo app de e-mail que você usa.`}</Text>
      </Dialog>
    </Screen>
  );
}
