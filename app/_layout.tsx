import "../global.css";
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AppState, AppStateStatus } from 'react-native';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { AppLockGate } from '@/features/app-lock/AppLockGate';
import type { TutorialPage } from '@/features/help/helpContent';
import TutorialProvider from '@/features/help/TutorialProvider';
import { AppLockProvider } from '@/features/app-lock/AppLockContext';
import { CrisisProvider } from '@/contexts/CrisisContext';
import { SyncProvider } from '@/contexts/SyncContext';
import { ConnectivityProvider } from '@/contexts/ConnectivityContext';
import { AdherenceRemindersProvider } from '@/features/reminders/AdherenceRemindersContext';
import { useConnectivity } from '@/hooks/useConnectivity';
import { useLocationSync } from '@/hooks/useLocationSync';
import { usePushTokenSync } from '@/hooks/usePushTokenSync';
import { supabase } from '@/lib/supabase';
import { useRouter, useSegments, useRootNavigationState } from 'expo-router';

import {
  Epilogue_300Light,
  Epilogue_400Regular,
  Epilogue_500Medium,
  Epilogue_600SemiBold,
  Epilogue_700Bold,
} from '@expo-google-fonts/epilogue';
import { ARQUIVOS_DE_FONTE } from '@/constants/typography';
import { resolverPaleta } from '@/constants/Colors';
import { ColorThemeProvider, useColorPalette } from '@/contexts/ColorThemeContext';
import { PreferencesProvider, usePreferences } from '@/contexts/PreferencesContext';

export {
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  initialRouteName: '(tabs)', 
};

SplashScreen.preventAutoHideAsync();

function AuthRefreshCoordinator() {
  const { status: connectivityStatus } = useConnectivity();
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const connectivityRef = useRef(connectivityStatus);
  const desiredRefreshRef = useRef(false);
  const appliedRefreshRef = useRef<boolean | null>(null);
  const operationRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);

  const reconcileRefresh = useCallback((desiredRefresh: boolean) => {
    desiredRefreshRef.current = desiredRefresh;

    if (operationRef.current) return;

    const operation = (async () => {
      while (mountedRef.current && appliedRefreshRef.current !== desiredRefreshRef.current) {
        const nextRefresh = desiredRefreshRef.current;

        try {
          if (nextRefresh) {
            await supabase.auth.startAutoRefresh();
          } else {
            await supabase.auth.stopAutoRefresh();
          }
        } catch {
        }

        appliedRefreshRef.current = nextRefresh;
      }
    })();

    operationRef.current = operation.finally(() => {
      operationRef.current = null;

      if (
        mountedRef.current &&
        appliedRefreshRef.current !== desiredRefreshRef.current
      ) {
        reconcileRefresh(desiredRefreshRef.current);
      }
    });
  }, []);

  useEffect(() => {
    connectivityRef.current = connectivityStatus;
    reconcileRefresh(
      appStateRef.current === 'active' && connectivityStatus === 'online',
    );
  }, [connectivityStatus, reconcileRefresh]);

  useEffect(() => {
    mountedRef.current = true;

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      appStateRef.current = nextAppState;
      reconcileRefresh(
        nextAppState === 'active' && connectivityRef.current === 'online',
      );
    });

    return () => {
      mountedRef.current = false;
      subscription.remove();
      void supabase.auth.stopAutoRefresh().catch(() => undefined);
    };
  }, [reconcileRefresh]);

  return null;
}

function RootLayoutNav() {
  const {
    localSession,
    localSessionStatus,
    isSetupCompleted,
    offlineSessionStatus,
  } = useAuth();
  const { status: connectivityStatus } = useConnectivity();
  const segments = useSegments();
  const router = useRouter();
  const navigationState = useRootNavigationState();
  const { roles } = useColorPalette();
  const { preferencias: { tema } } = usePreferences();
  const livoTheme = useMemo(() => {
    const base = tema === 'claro' ? DefaultTheme : DarkTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: roles.canvas,
        card: roles.canvas,
        text: roles.content,
        border: roles.line,
        primary: roles.primary,
      },
    };
  }, [tema, roles]);

  useEffect(() => {
    if (localSessionStatus === 'loading' || !navigationState?.key) return;

    const inAuthGroup = String(segments[0]) === '(auth)';
    const inSetupGroup = String(segments[0]) === '(setup)';

    const offlineSessionAccepted =
      connectivityStatus !== 'offline' || offlineSessionStatus === 'within_tolerance';

    if (!localSession || !offlineSessionAccepted) {
      if (!inAuthGroup) {
        router.replace('/login');
      }
    } else {
      if (connectivityStatus === 'unknown') return;

      if (inAuthGroup) {
        if (!isSetupCompleted) {
          router.replace('/(setup)/intro');
        } else {
          router.replace('/(tabs)');
        }
      } else if (!isSetupCompleted && !inSetupGroup) {
        router.replace('/(setup)/intro');
      } else if (isSetupCompleted && inSetupGroup) {
        router.replace('/(tabs)');
      }
    }
  }, [
    localSession,
    localSessionStatus,
    connectivityStatus,
    offlineSessionStatus,
    segments,
    isSetupCompleted,
    navigationState?.key,
  ]);

  let tutorialPage: TutorialPage | undefined;
  if (navigationState?.key && String(segments[0]) === '(tabs)') {
    const tab = String(segments[1] ?? 'index');
    if (tab === 'index') tutorialPage = 'home';
    if (tab === 'crisis') tutorialPage = 'active';
    if (tab === 'calendar') tutorialPage = 'history';
    if (tab === 'insights') tutorialPage = 'insights';
  } else if (navigationState?.key && String(segments[0]) === 'record-crisis') {
    tutorialPage = 'record';
  }
  return (
    <ThemeProvider value={livoTheme}>
      <TutorialProvider
        userId={localSession?.user.id}
        authenticated={!!localSession && connectivityStatus !== 'unknown' &&
          (connectivityStatus !== 'offline' || offlineSessionStatus === 'within_tolerance')}
        setupCompleted={isSetupCompleted}
        inSetup={String(segments[0]) === '(setup)'}
        name={typeof localSession?.user.user_metadata?.name === 'string' ? localSession.user.user_metadata.name : undefined}
        homeReady={tutorialPage === 'home'}
        page={tutorialPage}
        inHelp={String(segments[0]) === 'help'}
      >
        <Stack>
          <Stack.Screen name="(auth)" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="(setup)" options={{ headerShown: false }} />
          <Stack.Screen name="emergency" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="record-crisis" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="crisis/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="help" options={{ headerShown: false }} />
          <Stack.Screen name="help-category/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="appearance" options={{ headerShown: false }} />
          <Stack.Screen name="reminders" options={{ headerShown: false }} />
          <Stack.Screen name="settings/index" options={{ headerShown: false }} />
          <Stack.Screen name="settings/password" options={{ headerShown: false }} />
          <Stack.Screen name="settings/privacy" options={{ headerShown: false }} />
        </Stack>
      </TutorialProvider>
    </ThemeProvider>
  );
}

function ProtectedAppProviders() {
  useLocationSync();
  usePushTokenSync();

  return (
    <SyncProvider>
      <CrisisProvider>
        <AdherenceRemindersProvider>
          <RootLayoutNav />
        </AdherenceRemindersProvider>
      </CrisisProvider>
    </SyncProvider>
  );
}

export default function RootLayout() {
  return (
    <PreferencesProvider>
      <PreferredColorTheme>
        <RootContent />
      </PreferredColorTheme>
    </PreferencesProvider>
  );
}

function PreferredColorTheme({ children }: { children: React.ReactNode }) {
  const { preferencias: { tema, intensidadeCores, modoDeCores: mode } } = usePreferences();
  const palette = useMemo(() => resolverPaleta(tema, intensidadeCores, mode), [tema, intensidadeCores, mode]);

  return (
    <ColorThemeProvider palette={palette} mode={mode}>
      {children}
    </ColorThemeProvider>
  );
}

function RootContent() {
  const { pronto } = usePreferences();
  const [loaded, error] = useFonts({
    Epilogue_300Light,
    Epilogue_400Regular,
    Epilogue_500Medium,
    Epilogue_600SemiBold,
    Epilogue_700Bold,
    ...ARQUIVOS_DE_FONTE,
    ...FontAwesome.font,
  });

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded && pronto) {
      SplashScreen.hideAsync();
    }
  }, [loaded, pronto]);

  if (!loaded || !pronto) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ConnectivityProvider>
        <AuthRefreshCoordinator />
        <AuthProvider>
          <AppLockProvider>
            <AppLockGate>
              <ProtectedAppProviders />
            </AppLockGate>
          </AppLockProvider>
        </AuthProvider>
      </ConnectivityProvider>
    </GestureHandlerRootView>
  );
}
