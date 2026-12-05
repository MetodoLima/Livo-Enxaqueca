import { useRouter } from 'expo-router';
import { BookOpen, ChevronRight } from 'lucide-react-native';
import { View } from 'react-native';
import Card from '@/components/ui/Card';
import MenuItem from '@/components/ui/MenuItem';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { FAQ } from './helpContent';
import { useOpenTutorial } from './TutorialProvider';

export default function HelpScreen() {
  const router = useRouter();
  const openTutorial = useOpenTutorial();
  const { roles } = useColorPalette();

  return (
    <Screen scroll>
      <ScreenHeader title="Ajuda" onBack={() => router.canGoBack() ? router.back() : router.replace('/profile')} />
      <View className="gap-3">
        <MenuItem icon={BookOpen} label="Como usar o Livo" disabled={!openTutorial}
          onPress={() => {
            if (!openTutorial) return;
            openTutorial('home', undefined, true);
            router.dismissTo('/');
          }} />
        <Text variant="heading" accessibilityRole="header" className="mt-4">Perguntas frequentes</Text>
        {FAQ.map(({ id, title }) => (
          <Card key={id} padding="sm" accessibilityLabel={title}
            onPress={() => router.push({ pathname: '/help-category/[id]', params: { id } })}>
            <View className="min-h-12 flex-row items-center gap-3">
              <Text className="flex-1" weight="semibold">{title}</Text>
              <ChevronRight size={20} color={roles.contentMuted} accessible={false} />
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
