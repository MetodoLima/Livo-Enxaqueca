import type { ReactNode, RefObject } from 'react';
import { StatusBar, View, type ScrollView } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { cssInterop } from 'nativewind';
import KeyboardAwareScroll from '@/components/ui/KeyboardAwareScroll';
import { useTema } from '@/hooks/useTema';
import { useThemeVars } from '@/contexts/ColorThemeContext';

cssInterop(SafeAreaView, { className: 'style' });

const FOLGA_DO_RODAPE = 24;

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  scrollRef?: RefObject<ScrollView | null>;
  padded?: boolean;
  footer?: ReactNode;
  className?: string;
}

export default function Screen({ children, scroll = false, scrollRef, padded = true, footer, className = '' }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const { tema } = useTema();
  const themeVars = useThemeVars();
  const padding = padded ? 'px-gutter' : '';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="flex-1 bg-canvas" style={themeVars}>
      <StatusBar barStyle={tema === 'claro' ? 'dark-content' : 'light-content'} />
      {scroll ? (
        <KeyboardAwareScroll externalRef={scrollRef} className="flex-1" contentContainerClassName={`grow pb-section ${padding} ${className}`}>
          {children}
        </KeyboardAwareScroll>
      ) : (
        <View className={`flex-1 ${padding} ${className}`}>{children}</View>
      )}
      {footer ? (
        <View
          className="flex-row items-center gap-3 border-t border-line bg-canvas px-gutter pt-4"
          style={{ paddingBottom: Math.max(insets.bottom, FOLGA_DO_RODAPE) }}
        >
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}
