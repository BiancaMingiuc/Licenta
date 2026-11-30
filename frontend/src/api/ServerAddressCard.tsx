/**
 * Where the app points, editable by the person using it.
 *
 * Shared by the login screen and the profile screen rather than written
 * twice. The login screen needs it because a wrong address makes signing in
 * impossible, so a control reachable only after sign-in would be unreachable
 * exactly when it matters.
 *
 * Changing the address does two things beyond storing a string, and both are
 * correctness rather than tidiness:
 *
 * 1. **The cache is emptied.** People, cameras and events held in memory
 *    belong to the hub that was being talked to. Pointing at a second hub
 *    without clearing them would show one hub's journal under another hub's
 *    address -- in a multi-tenant system, the worst possible confusion.
 * 2. **The session is ended.** The token was issued and signed by the
 *    previous server. Sending it to a different one discloses a valid
 *    credential to a host that never issued it, and would be rejected anyway.
 */

import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Text, TextInput, useTheme } from 'react-native-paper';

import { configureApi, getApiBaseUrl, getBuildTimeApiBaseUrl } from './client';
import {
  clearServerAddress,
  loadServerAddress,
  normaliseServerAddress,
  saveServerAddress,
} from './serverAddress';
import { useAuth } from '../auth/AuthContext';
import type { AppTheme } from '../theme/theme';

export function ServerAddressCard({
  /** Start folded, showing only the current address. Used on the login screen. */
  collapsible = false,
}: {
  collapsible?: boolean;
}) {
  const theme = useTheme<AppTheme>();
  const queryClient = useQueryClient();
  const { isSignedIn, signOut } = useAuth();

  const [current, setCurrent] = useState(() => getApiBaseUrl());
  const [expanded, setExpanded] = useState(!collapsible);
  const [draft, setDraft] = useState(() => getApiBaseUrl());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    async (address: string | null) => {
      // `null` means "go back to the compiled-in default": the stored
      // override is removed rather than overwritten, so a later build with a
      // different default is honoured instead of being shadowed forever by a
      // value typed once.
      const effective = address ?? getBuildTimeApiBaseUrl();
      const changed = effective !== getApiBaseUrl();

      if (address === null) {
        await clearServerAddress();
      } else {
        await saveServerAddress(address);
      }
      configureApi({ baseUrl: effective });
      setCurrent(effective);
      setDraft(effective);

      if (changed) {
        queryClient.clear();
        if (isSignedIn) {
          // Deliberately after the cache is emptied: `signOut` clears it too,
          // and doing it here as well keeps this correct if that ever changes.
          await signOut();
        }
      }
      return changed;
    },
    [isSignedIn, queryClient, signOut],
  );

  const save = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const validation = normaliseServerAddress(draft);
      if (!validation.value) {
        setError(validation.error);
        return;
      }
      const changed = await apply(validation.value);
      // The normalised value is reported back whenever it differs from what
      // was typed. Storing something else silently is how a user ends up
      // debugging a value they cannot see -- "I typed the right address and
      // it still fails", with the missing port invisible.
      setNotice(
        [
          validation.adjusted ? `Saved as ${validation.value}.` : 'Address saved.',
          changed && isSignedIn ? 'You have been signed out: the session belonged to the previous hub.' : null,
        ]
          .filter(Boolean)
          .join(' '),
      );
    } finally {
      setBusy(false);
    }
  }, [apply, draft, isSignedIn]);

  const reset = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await apply(null);
      setNotice(`Back to the built-in address: ${getBuildTimeApiBaseUrl() || '(none set)'}.`);
    } finally {
      setBusy(false);
    }
  }, [apply]);

  const revert = useCallback(async () => {
    // Reads storage rather than trusting `current`, so the field returns to
    // what is actually in effect even if the component was re-created.
    const stored = await loadServerAddress();
    setDraft(stored ?? getBuildTimeApiBaseUrl());
    setError(null);
    setNotice(null);
  }, []);

  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.content}>
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text variant="titleSmall">Hub address</Text>
            <Text variant="bodySmall" style={{ opacity: 0.7 }} selectable>
              {current || 'Not configured'}
            </Text>
          </View>
          {collapsible ? (
            <Button compact onPress={() => setExpanded((open) => !open)}>
              {expanded ? 'Hide' : 'Change'}
            </Button>
          ) : null}
        </View>

        {expanded ? (
          <>
            <TextInput
              label="Address of the Raspberry Pi"
              value={draft}
              onChangeText={(value) => {
                setDraft(value);
                setError(null);
                setNotice(null);
              }}
              mode="outlined"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              disabled={busy}
              placeholder="192.168.1.50:8000"
              left={<TextInput.Icon icon="server-network" />}
              accessibilityLabel="Hub address"
            />

            <Text variant="bodySmall" style={{ opacity: 0.6 }}>
              The app talks only to this address. Type the hub&apos;s address on your
              network — a bare address gets port 8000 and plain http.
            </Text>

            {error ? (
              <HelperText type="error" visible padding="none">
                {error}
              </HelperText>
            ) : null}
            {notice ? (
              <HelperText type="info" visible padding="none">
                {notice}
              </HelperText>
            ) : null}

            <View style={styles.actions}>
              <Button
                mode="contained"
                onPress={() => void save()}
                loading={busy}
                disabled={busy || draft.trim().length === 0}
              >
                Save
              </Button>
              <Button onPress={() => void revert()} disabled={busy}>
                Undo
              </Button>
              <Button
                onPress={() => void reset()}
                disabled={busy || current === getBuildTimeApiBaseUrl()}
                textColor={theme.colors.onSurfaceVariant}
              >
                Built-in
              </Button>
            </View>
          </>
        ) : null}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
  },
  content: {
    gap: 12,
    paddingVertical: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
