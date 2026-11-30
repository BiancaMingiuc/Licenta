/**
 * Root layout: everything every screen depends on.
 *
 * Order matters here, and each nesting level is load-bearing:
 *
 * - The theme wraps the navigator so navigation surfaces are themed too.
 * - `QueryClientProvider` wraps `AuthProvider`, not the other way round,
 *   because signing out has to EMPTY the cache. On a shared laptop browser a
 *   second administrator signing in would otherwise be shown the first one's
 *   cached people and events until each query refetched.
 * - `AuthProvider` wraps the navigator so a screen can redirect on the very
 *   first render instead of flashing the dashboard before the token is read.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useState } from 'react';
import { useColorScheme } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { createQueryClient } from '../src/api/queryClient';
import { AuthProvider } from '../src/auth/AuthContext';
import { darkTheme, lightTheme } from '../src/theme/theme';

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? darkTheme : lightTheme;

  // Created once for the life of the app. Built inline instead, a re-render
  // would hand every screen a brand-new empty cache and the app would reload
  // all of its data on, for example, a change of colour scheme.
  const [queryClient] = useState(createQueryClient);

  return (
    <SafeAreaProvider>
      <PaperProvider
        theme={theme}
        settings={{
          // Paper's default icon set comes from react-native-vector-icons,
          // whose fonts are not registered in an Expo app. Supplying the Expo
          // icon component instead avoids blank squares where icons belong.
          icon: (props) => <MaterialCommunityIcons {...props} />,
        }}
      >
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: theme.colors.background },
                animation: 'fade',
              }}
            />
          </AuthProvider>
        </QueryClientProvider>
      </PaperProvider>
    </SafeAreaProvider>
  );
}
