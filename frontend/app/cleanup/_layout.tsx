/**
 * Journal retention route group.
 *
 * Outside the tab group for the same reason as the person and camera groups:
 * it is a push, not a tab, so it does not inherit the tabs' guard and applies
 * the SAME shared guards rather than a second hand-written copy.
 *
 * `RoleGate` is not cosmetic here. `DELETE /api/logs/` requires ADMIN, and on
 * the web an APP_USER can type `/cleanup` in the address bar. Without the gate
 * they would reach a screen whose only button destroys records and answers
 * 403, which reads as a broken application rather than as a permission they do
 * not have.
 */

import { Stack } from 'expo-router';
import React from 'react';
import { useTheme } from 'react-native-paper';

import { RoleGate } from '../../src/auth/RoleGate';
import { SessionGate } from '../../src/auth/SessionGate';
import type { AppTheme } from '../../src/theme/theme';

export default function CleanupLayout() {
  const theme = useTheme<AppTheme>();

  return (
    <SessionGate>
      <RoleGate allow={['ADMIN']}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: theme.colors.surface },
            headerTitleStyle: { fontWeight: '700' },
            headerTintColor: theme.colors.onSurface,
            contentStyle: { backgroundColor: theme.colors.background },
            title: 'Journal retention',
          }}
        />
      </RoleGate>
    </SessionGate>
  );
}
