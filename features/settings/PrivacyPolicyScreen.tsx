import { useRouter } from 'expo-router';
import { View } from 'react-native';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { POLITICA_ATUALIZADA_EM, POLITICA_DE_PRIVACIDADE } from '@/constants/privacyPolicy';

export default function PrivacyPolicyScreen() {
  const router = useRouter();

  return (
    <Screen scroll>
      <ScreenHeader
        title="Política de privacidade"
        subtitle={POLITICA_ATUALIZADA_EM ? `Atualizada em ${POLITICA_ATUALIZADA_EM}` : undefined}
        onBack={() => router.back()}
      />
      <View className="gap-6">
        {POLITICA_DE_PRIVACIDADE.map((secao) => (
          <View key={secao.titulo} className="gap-2">
            <Text variant="heading">{secao.titulo}</Text>
            <Text>{secao.texto}</Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}
