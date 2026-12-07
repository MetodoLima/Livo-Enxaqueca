import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Card from '@/components/ui/Card';
import Screen from '@/components/ui/Screen';
import ScreenHeader from '@/components/ui/ScreenHeader';
import Text from '@/components/ui/Text';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { getFaqCategory } from './helpContent';

function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [expanded, setExpanded] = useState(false);
  const { roles } = useColorPalette();
  const Indicator = expanded ? ChevronUp : ChevronDown;

  return (
    <Card padding="xs">
      <Pressable
        className="min-h-12 flex-row items-center gap-3 px-4 py-3 active:opacity-70"
        accessibilityRole="button"
        accessibilityLabel={question}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
      >
        <Text className="flex-1" weight="semibold">{question}</Text>
        <Indicator size={20} color={roles.contentMuted} accessible={false} />
      </Pressable>
      {expanded ? <Text className="border-t border-line px-4 py-3">{answer}</Text> : null}
    </Card>
  );
}

export default function FaqCategoryScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const category = getFaqCategory(id);
  return (
    <Screen scroll>
      <ScreenHeader title={category?.title ?? 'Perguntas frequentes'} subtitle="Ajuda"
        onBack={() => router.canGoBack() ? router.back() : router.replace('/help')} />
      <View className="gap-2">
        {category ? category.items.map(({ id: itemId, question, answer }) => (
          <FaqItem key={itemId} question={question} answer={answer} />
        )) : <Text>Categoria indisponível.</Text>}
      </View>
    </Screen>
  );
}
