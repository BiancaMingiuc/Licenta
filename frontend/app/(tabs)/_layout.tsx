/**
 * Authenticated area.
 *
 * The guard lives here rather than in each screen: a route added to this
 * group is protected by being in the group, so a new screen cannot be
 * forgotten and left reachable without a session.
 *
 * This is a convenience guard, not a security boundary. Nothing is trusted on
 * the client -- every route the screens call is enforced by the backend's own
 * role checks. Hiding a tab only avoids showing a user buttons that would
 * return 403.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs, useRouter } from 'expo-router';
import React from 'react';
import { IconButton, useTheme } from 'react-native-paper';

import { SessionGate } from '../../src/auth/SessionGate';
import { useAuth } from '../../src/auth/AuthContext';
import type { AppTheme } from '../../src/theme/theme';

export default function TabsLayout() {
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const { role } = useAuth();
  const isAdmin = role === 'ADMIN';

  return (
    <SessionGate>
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: theme.colors.surface },
          headerTitleStyle: { fontWeight: '700' },
          tabBarActiveTintColor: theme.colors.primary,
          tabBarStyle: {
            backgroundColor: theme.colors.surface,
            borderTopColor: theme.colors.outlineVariant,
          },
        }}
      >
        <Tabs.Screen
          name="journal"
          options={{
            title: 'Journal',
            tabBarIcon: ({ color, size }) => (
              <MaterialCommunityIcons name="clipboard-text-clock" color={color} size={size} />
            ),
            // Retention lives behind the journal rather than in its own tab:
            // it acts on exactly what this screen shows, and a destructive
            // action deserves to be one deliberate tap away rather than
            // permanently on the bar next to the screens used daily.
            // Rendered only for an administrator, because `DELETE /api/logs/`
            // requires ADMIN -- the route's own gate is in
            // `app/cleanup/_layout.tsx`.
            headerRight: isAdmin
              ? () => (
                  <IconButton
                    icon="delete-sweep"
                    accessibilityLabel="Delete old records"
                    onPress={() => router.push('/cleanup')}
                  />
                )
              : undefined,
          }}
        />
        <Tabs.Screen
          name="people"
          options={{
            title: 'People',
            tabBarIcon: ({ color, size }) => (
              <MaterialCommunityIcons name="account-group" color={color} size={size} />
            ),
            // Hidden from the bar for anyone who is not an administrator,
            // because every route the screen calls requires ADMIN. This only
            // removes the button: on the web the URL is still typeable, which
            // is why `app/person/_layout.tsx` and the screen itself apply the
            // role gate as well.
            href: isAdmin ? undefined : null,
          }}
        />
        <Tabs.Screen
          name="cameras"
          options={{
            title: 'Cameras',
            tabBarIcon: ({ color, size }) => (
              <MaterialCommunityIcons name="video-outline" color={color} size={size} />
            ),
            // Reading cameras is allowed to any signed-in user -- the journal
            // needs their names -- but this screen REGISTERS and deletes
            // them, so it is administration. Same reasoning as the people
            // tab: hiding the button is not the guard, the role gate inside
            // the screen and in `app/camera/_layout.tsx` is.
            href: isAdmin ? undefined : null,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, size }) => (
              <MaterialCommunityIcons name="account-circle" color={color} size={size} />
            ),
          }}
        />
      </Tabs>
    </SessionGate>
  );
}
