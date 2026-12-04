import { useRouter } from 'expo-router';
import { Bell, CloudSun, Info, MapPin, ThermometerSun } from 'lucide-react-native';
import { View } from 'react-native';
import Card from '@/components/ui/Card';
import IconBadge from '@/components/ui/IconBadge';
import Notice from '@/components/ui/Notice';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { useColorPalette } from '@/contexts/ColorThemeContext';

export default function RemindersScreen() {
  const router = useRouter();
  const { roles } = useColorPalette();

  return (
    <Screen scroll>
      <ScreenHeader
        title="Lembretes"
        subtitle="Categorias de notificações previstas"
        onBack={() => router.back()}
      />

      <View className="gap-6">
        <Notice icon={Info} tone="primary">
          As opções para ativar e personalizar suas notificações estarão disponíveis em breve.
        </Notice>

        <Card padding="md" className="gap-4">
          <View className="flex-row items-center gap-3">
            <IconBadge icon={Bell} tone="primary" />
            <View className="flex-1 gap-1">
              <Text variant="heading">Lembretes de adesão</Text>
              <Text variant="caption" tone="muted">
                Acompanhamento contínuo
              </Text>
            </View>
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
              Os alertas considerarão as condições climáticas da sua localização.
            </Text>
          </View>
        </Card>
      </View>
    </Screen>
  );
}
