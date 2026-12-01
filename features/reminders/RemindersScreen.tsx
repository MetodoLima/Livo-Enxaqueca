import { useRouter } from 'expo-router';
import { Bell, CircleAlert, CloudSun, MapPin, ThermometerSun, WifiOff } from 'lucide-react-native';
import { ActivityIndicator, View } from 'react-native';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Chip from '@/components/ui/Chip';
import IconBadge from '@/components/ui/IconBadge';
import Notice from '@/components/ui/Notice';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import SwitchRow from '@/components/ui/SwitchRow';
import Text from '@/components/ui/Text';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { useWeatherAlerts } from '@/features/reminders/useWeatherAlerts';

export default function RemindersScreen() {
  const router = useRouter();
  const { roles } = useColorPalette();
  const {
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
  } = useWeatherAlerts();

  return (
    <Screen scroll>
      <ScreenHeader
        title="Lembretes"
        subtitle="Gerencie suas notificações de acompanhamento"
        onBack={() => router.back()}
      />

      <View className="gap-6">
        <Card padding="md" className="gap-4">
          <View className="flex-row items-center gap-3">
            <IconBadge icon={Bell} tone="primary" />
            <View className="flex-1 gap-1">
              <Text variant="heading">Lembretes de adesão</Text>
              <Text variant="caption" tone="muted">
                Acompanhamento contínuo
              </Text>
            </View>
            <Chip label="Em breve" />
          </View>

          <Text>
            Notificações para incentivar o uso contínuo do Livo e ajudar você a manter seus registros em dia.
          </Text>

          <Card surface="raised" padding="sm" className="gap-2">
            <Text variant="caption" weight="semibold" tone="muted" className="uppercase">
              O que você poderá acompanhar
            </Text>
            <Text variant="caption">• Registro de episódios de enxaqueca</Text>
            <Text variant="caption">• Registro de informações do seu cotidiano</Text>
          </Card>
        </Card>

        <Card padding="md" className="gap-4">
          <View className="flex-row items-center gap-3">
            <IconBadge icon={CloudSun} tone="attention" />
            <View className="flex-1 gap-1">
              <Text variant="heading">Alertas relacionados ao clima</Text>
              <Text variant="caption" tone="muted">
                Condições climáticas da sua região
              </Text>
            </View>
          </View>

          <Text>
            Avisos sobre mudanças e extremos climáticos que podem ser relevantes para o acompanhamento da enxaqueca.
          </Text>

          <Notice icon={ThermometerSun} tone="attention">
            Exemplo: Alerta de calor! A sensação térmica prevista é de 40 °C. Fique atento às condições climáticas e mantenha-se hidratado.
          </Notice>

          <View className="flex-row items-center gap-2">
            <MapPin size={16} color={roles.contentMuted} />
            <Text variant="caption" tone="muted" className="flex-1">
              Os alertas considerarão as condições climáticas da sua localização aproximada.
            </Text>
          </View>

          {!isOnline ? (
            <Notice icon={WifiOff} tone="attention">
              Sem internet. Conecte-se para ativar ou desativar os alertas climáticos.
            </Notice>
          ) : null}

          {erroCarga ? (
            <View className="gap-3">
              <Notice icon={CircleAlert} tone="danger">
                {erroCarga}
              </Notice>
              <Button title="Tentar novamente" variant="secondary" onPress={() => void recarregar()} />
            </View>
          ) : carregando ? (
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel="Carregando preferência de alertas climáticos"
              className="min-h-12 flex-row items-center justify-center gap-3 py-2"
            >
              <ActivityIndicator size="small" color={roles.primary} />
              <Text variant="caption" tone="muted">
                Carregando configuração...
              </Text>
            </View>
          ) : (
            <View className="gap-3">
              <SwitchRow
                label="Alertas de calor intenso"
                description={atualizando ? 'Atualizando configuração...' : 'Receba avisos quando houver calor intenso na sua região'}
                value={climaAtivo}
                onValueChange={(valor) => void alternar(valor)}
                disabled={atualizando || !isOnline}
              />

              {atualizando ? (
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel="Salvando preferência de alertas climáticos"
                  className="flex-row items-center gap-2"
                >
                  <ActivityIndicator size="small" color={roles.primary} />
                  <Text variant="caption" tone="muted">
                    Configurando permissões e localização...
                  </Text>
                </View>
              ) : null}

              {aviso ? (
                <View className="gap-3">
                  <Notice icon={CircleAlert} tone="attention">
                    {aviso}
                  </Notice>
                  {precisaConfiguracoes ? (
                    <Button
                      title="Abrir configurações do aparelho"
                      variant="secondary"
                      onPress={abrirConfiguracoes}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          )}
        </Card>
      </View>
    </Screen>
  );
}
