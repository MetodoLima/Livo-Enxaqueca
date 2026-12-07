import { BottomTabBar } from '@react-navigation/bottom-tabs';
import { PlatformPressable } from '@react-navigation/elements';
import { TutorialSurface, useTutorialTarget } from '@/features/help/TutorialProvider';
import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, Calendar, Wind, BarChart2, User } from 'lucide-react-native';
import Text from '@/components/ui/Text';
import { escalaMaximaDoSistema, estiloDeTexto } from '@/constants/typography';
import { useColorPalette } from '@/contexts/ColorThemeContext';
import { usePreferences } from '@/contexts/PreferencesContext';
import { useCrisis } from '@/contexts/CrisisContext';

function Rotulo({ texto, focused }: { texto: string; focused: boolean }) {
  return (
    <Text variant="caption" tone={focused ? 'primary' : 'muted'}>
      {texto}
    </Text>
  );
}

export default function TabLayout() {
  const barTarget = useTutorialTarget('tab-bar');
  const crisisTarget = useTutorialTarget('home-tabs');
  const historyTarget = useTutorialTarget('home-history');
  const insightsTarget = useTutorialTarget('home-insights');
  const profileTarget = useTutorialTarget('home-profile');
  const { hasActiveCrisis } = useCrisis();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { preferencias } = usePreferences();
  const { roles } = useColorPalette();
  const linhaDoRotulo = Math.ceil(
    (estiloDeTexto('caption', 'regular', preferencias).lineHeight ?? 0) *
      Math.min(fontScale, escalaMaximaDoSistema(preferencias)),
  );

  return (
    <TutorialSurface withTabs>
      <Tabs
        tabBar={(props) => (
          <View ref={barTarget} collapsable={false}><BottomTabBar {...props} /></View>
        )}
        screenOptions={{
          tabBarActiveTintColor: roles.primary,
          tabBarInactiveTintColor: roles.contentMuted,
          tabBarStyle: {
            backgroundColor: roles.surface,
            borderTopWidth: 0,
            elevation: 0,
            shadowOpacity: 0,
            height: 52 + linhaDoRotulo + insets.bottom,
            paddingBottom: 12 + insets.bottom,
            paddingTop: 8,
          },
          headerShown: false,
        }}>
        <Tabs.Screen
          name="index"
          options={{
            title: 'Início',
            tabBarLabel: ({ focused }) => <Rotulo texto="Início" focused={focused} />,
            tabBarIcon: (props) => <Home size={24} color={props.color} />,
          }}
        />
        <Tabs.Screen
          name="calendar"
          options={{
            title: 'Histórico',
            tabBarButton: (props) => (
              <PlatformPressable {...props} ref={historyTarget} collapsable={false} />
            ),
            tabBarLabel: ({ focused }) => <Rotulo texto="Histórico" focused={focused} />,
            tabBarIcon: (props) => <Calendar size={24} color={props.color} />,
          }}
        />

        <Tabs.Screen
          name="crisis"
          options={{
            title: '',
            tabBarButton: (props) => <PlatformPressable {...props} ref={crisisTarget} collapsable={false} />,
            tabBarAccessibilityLabel: hasActiveCrisis ? 'Crise em andamento' : 'Crise',
            tabBarIcon: ({ focused }) => (
              <View
                className={`mb-5 h-14 w-14 items-center justify-center rounded-full ${hasActiveCrisis ? 'bg-danger' : 'bg-primary'}`}
                style={focused ? { transform: [{ scale: 1.08 }] } : undefined}
              >
                <Wind size={24} color={roles.canvas} />
              </View>
            ),
            tabBarLabel: () => null,
          }}
        />

        <Tabs.Screen
          name="insights"
          options={{
            title: 'Insights',
            tabBarButton: (props) => <PlatformPressable {...props} ref={insightsTarget} collapsable={false} />,
            tabBarLabel: ({ focused }) => <Rotulo texto="Insights" focused={focused} />,
            tabBarIcon: (props) => <BarChart2 size={24} color={props.color} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Perfil',
            tabBarButton: (props) => <PlatformPressable {...props} ref={profileTarget} collapsable={false} />,
            tabBarLabel: ({ focused }) => <Rotulo texto="Perfil" focused={focused} />,
            tabBarIcon: (props) => <User size={24} color={props.color} />,
          }}
        />
      </Tabs>
    </TutorialSurface>
  );
}
