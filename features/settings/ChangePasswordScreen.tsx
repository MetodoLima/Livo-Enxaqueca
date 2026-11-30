import { useRouter } from 'expo-router';
import { CircleAlert, Lock, WifiOff } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { AccessibilityInfo, View, type TextInput } from 'react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import IconBadge from '@/components/ui/IconBadge';
import Notice from '@/components/ui/Notice';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import TextField from '@/components/ui/TextField';
import { useAuth } from '@/contexts/AuthContext';
import { DICA_DA_SENHA } from '@/lib/passwordRules';
import {
  erroDaTrocaDeSenha,
  validarTrocaDeSenha,
  type CampoDaSenha,
  type ErrosDaSenha,
} from '@/features/settings/settingsPresentation';
import { useConnectivity } from '@/hooks/useConnectivity';
import { sessionRepository } from '@/repositories';

const ORDEM: CampoDaSenha[] = ['atual', 'nova', 'repetida'];

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erros, setErros] = useState<ErrosDaSenha>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const refs: Record<CampoDaSenha, React.RefObject<TextInput | null>> = {
    atual: useRef<TextInput>(null),
    nova: useRef<TextInput>(null),
    repetida: useRef<TextInput>(null),
  };

  const mostrarErros = (novos: ErrosDaSenha) => {
    setErros(novos);
    const primeiro = ORDEM.find((campo) => novos[campo]);
    if (primeiro) {
      refs[primeiro].current?.focus();
      AccessibilityInfo.announceForAccessibility(novos[primeiro] ?? '');
    }
  };

  const salvar = async () => {
    setErroGeral(null);
    const locais = validarTrocaDeSenha({ atual, nova, repetida });
    if (Object.keys(locais).length > 0) {
      mostrarErros(locais);
      return;
    }
    setErros({});

    if (!user?.email) {
      setErroGeral('Não foi possível trocar a senha agora. Tente de novo.');
      return;
    }

    setSalvando(true);
    try {
      const { codigo } = await sessionRepository.alterarSenha(user.email, atual, nova);
      if (codigo) {
        const { campo, mensagem } = erroDaTrocaDeSenha(codigo);
        if (campo === 'geral') {
          setErroGeral(mensagem);
          AccessibilityInfo.announceForAccessibility(mensagem);
        } else {
          mostrarErros({ [campo]: mensagem });
        }
        return;
      }
      router.dismissTo({ pathname: '/settings', params: { aviso: 'senha-alterada' } });
    } catch {
      const { mensagem } = erroDaTrocaDeSenha('desconhecido');
      setErroGeral(mensagem);
      AccessibilityInfo.announceForAccessibility(mensagem);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Screen scroll>
      <ScreenHeader title="Alterar senha" onBack={() => router.back()} />

      <View className="gap-4">
        {!isOnline ? (
          <Notice icon={WifiOff} tone="attention">
            Sem internet. Conecte-se para trocar a senha.
          </Notice>
        ) : null}

        <Card padding="sm" className="gap-4">
          <View className="flex-row items-center gap-3">
            <IconBadge icon={Lock} />
            <View className="flex-1 gap-1">
              <Text variant="heading">Nova senha</Text>
              <Text variant="caption" tone="muted">
                Você continua conectado neste aparelho.
              </Text>
            </View>
          </View>

          <TextField
            ref={refs.atual}
            label="Senha atual"
            value={atual}
            onChangeText={setAtual}
            error={erros.atual}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            onSubmitEditing={() => refs.nova.current?.focus()}
          />
          <TextField
            ref={refs.nova}
            label="Nova senha"
            value={nova}
            onChangeText={setNova}
            error={erros.nova}
            hint={DICA_DA_SENHA}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            onSubmitEditing={() => refs.repetida.current?.focus()}
          />
          <TextField
            ref={refs.repetida}
            label="Repita a nova senha"
            value={repetida}
            onChangeText={setRepetida}
            error={erros.repetida}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={salvar}
          />

          {erroGeral ? (
            <Notice icon={CircleAlert} tone="danger">
              {erroGeral}
            </Notice>
          ) : null}

          <Button
            title="Salvar nova senha"
            onPress={salvar}
            loading={salvando}
            disabled={!isOnline}
            accessibilityHint={isOnline ? undefined : 'Precisa de internet. Conecte-se para trocar a senha'}
          />
        </Card>
      </View>
    </Screen>
  );
}
