/**
 * Journal retention: delete old surveillance records, on purpose.
 *
 * The screen is built around one idea: an irreversible bulk deletion must be
 * PREVIEWED by the server, not estimated by the client. The count shown below
 * is `total` from `GET /api/logs/` with the identical filters, which the
 * backend documents as interpreting the same code path as the deletion. So
 * the number is the server's own count of the set about to be destroyed, not
 * a client-side approximation that could be wrong in the one direction that
 * matters.
 *
 * Three further properties are deliberate:
 *
 * - **Deleting the entire journal needs a separate acknowledgement.** With no
 *   filters at all the request destroys the hub's whole audit trail. Treated
 *   as just another filter combination, the most destructive action would be
 *   the easiest one to reach by accident.
 *
 * - **The result states that photo files are NOT removed.** Deleting a row
 *   does not delete the JPEG the hub saved; the backend reports how many
 *   deleted entries referenced one precisely so this cannot be discovered
 *   later. On biometric data, believing the images went with the records is
 *   exactly the belief that must not be wrong.
 *
 * - **It is honest about being manual.** Decision D2 requires a retention
 *   policy; this screen is its mechanism, not its automation. Nothing calls
 *   it on a schedule yet, and the screen says so rather than implying the
 *   obligation is met.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Checkbox,
  Dialog,
  Divider,
  Menu,
  Portal,
  RadioButton,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import { ApiError, logs as logsApi } from '../../src/api/client';
import { queryKeys } from '../../src/api/queryClient';
import type { DetectionReason, PurgeResult } from '../../src/api/types';
import { EventRow } from '../../src/journal/EventRow';
import {
  RETENTION_PRESET_LABELS,
  deletesEverything,
  useCleanupFilters,
  useCleanupPreview,
  useJournalSize,
  usePurgeJournal,
  type RetentionPreset,
} from '../../src/journal/useCleanup';
import { REASON_TEXT, type AppTheme } from '../../src/theme/theme';

const RETENTION_ORDER: readonly RetentionPreset[] = [
  '7d',
  '30d',
  '90d',
  '180d',
  '365d',
  'all',
];

export default function JournalCleanupScreen() {
  const theme = useTheme<AppTheme>();
  const router = useRouter();

  const [filters, setFilters] = useCleanupFilters();
  const [cameraMenu, setCameraMenu] = useState(false);
  const [statusMenu, setStatusMenu] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PurgeResult | null>(null);

  const preview = useCleanupPreview(filters);
  const journalSize = useJournalSize();
  const purge = usePurgeJournal();

  // Shares the journal screen's cache entry, so opening this screen does not
  // re-ask for values the application already holds.
  const options = useQuery({
    queryKey: queryKeys.journalFilterOptions,
    queryFn: () => logsApi.filterOptions(),
    retry: false,
  });

  const matched = preview.data?.total ?? 0;
  const totalEntries = journalSize.data?.total ?? 0;
  const everything = deletesEverything(filters);
  // The acknowledgement is only demanded for the whole-journal case, so a
  // routine retention sweep is not made tedious by a tick-box that would stop
  // being read.
  const blocked = matched === 0 || (everything && !acknowledged) || purge.isPending;

  const run = async () => {
    setConfirmVisible(false);
    setError(null);
    try {
      const outcome = await purge.mutateAsync(filters);
      setResult(outcome);
      setAcknowledged(false);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : 'The entries were not deleted.',
      );
    }
  };

  const statusLabel = filters.status
    ? (REASON_TEXT[filters.status]?.title ?? filters.status)
    : 'Any outcome';

  return (
    <>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: theme.maxContentWidth, alignSelf: 'center', width: '100%' },
        ]}
      >
        <View style={styles.intro}>
          <Text variant="headlineSmall" style={styles.title}>
            Delete old records
          </Text>
          <Text variant="bodyMedium" style={styles.subtitle}>
            Surveillance entries are evidence, so nothing here is reversible. Choose what to
            keep, check the preview, then confirm.
          </Text>
        </View>

        <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
          <Card.Content>
            <Text variant="titleSmall" style={styles.sectionLabel}>
              Keep entries newer than
            </Text>

            <View style={[styles.group, { borderColor: theme.colors.outlineVariant }]}>
              {RETENTION_ORDER.map((preset) => {
                const selected = filters.retention === preset;
                const destructive = preset === 'all';
                return (
                  <TouchableRipple
                    key={preset}
                    onPress={() => {
                      setFilters({ ...filters, retention: preset });
                      // Re-armed on every change: an acknowledgement given for
                      // one selection must not carry over to a different, and
                      // possibly much larger, one.
                      setAcknowledged(false);
                      setResult(null);
                    }}
                    disabled={purge.isPending}
                  >
                    <View style={styles.groupRow}>
                      <RadioButton
                        value={preset}
                        status={selected ? 'checked' : 'unchecked'}
                        onPress={() => {
                          setFilters({ ...filters, retention: preset });
                          setAcknowledged(false);
                          setResult(null);
                        }}
                        disabled={purge.isPending}
                      />
                      <Text
                        variant="bodyLarge"
                        style={
                          destructive ? { color: theme.colors.error, fontWeight: '700' } : undefined
                        }
                      >
                        {RETENTION_PRESET_LABELS[preset]}
                      </Text>
                    </View>
                  </TouchableRipple>
                );
              })}
            </View>

            <Text variant="titleSmall" style={styles.sectionLabel}>
              Narrow it further (optional)
            </Text>

            <View style={styles.menuRow}>
              <Menu
                visible={cameraMenu}
                onDismiss={() => setCameraMenu(false)}
                anchor={
                  <Button
                    mode="outlined"
                    icon="video-outline"
                    onPress={() => setCameraMenu(true)}
                    disabled={purge.isPending}
                  >
                    {filters.cameraId ?? 'Any camera'}
                  </Button>
                }
              >
                <Menu.Item
                  title="Any camera"
                  onPress={() => {
                    setFilters({ ...filters, cameraId: null });
                    setCameraMenu(false);
                    setAcknowledged(false);
                    setResult(null);
                  }}
                />
                <Divider />
                {(options.data?.cameras ?? []).map((cameraId) => (
                  <Menu.Item
                    key={cameraId}
                    title={cameraId}
                    onPress={() => {
                      setFilters({ ...filters, cameraId });
                      setCameraMenu(false);
                      setAcknowledged(false);
                      setResult(null);
                    }}
                  />
                ))}
              </Menu>

              <Menu
                visible={statusMenu}
                onDismiss={() => setStatusMenu(false)}
                anchor={
                  <Button
                    mode="outlined"
                    icon="filter-variant"
                    onPress={() => setStatusMenu(true)}
                    disabled={purge.isPending}
                  >
                    {statusLabel}
                  </Button>
                }
              >
                <Menu.Item
                  title="Any outcome"
                  onPress={() => {
                    setFilters({ ...filters, status: null });
                    setStatusMenu(false);
                    setAcknowledged(false);
                    setResult(null);
                  }}
                />
                <Divider />
                {(options.data?.statuses ?? []).map((status) => (
                  <Menu.Item
                    key={status}
                    title={REASON_TEXT[status as DetectionReason]?.title ?? status}
                    onPress={() => {
                      setFilters({ ...filters, status: status as DetectionReason });
                      setStatusMenu(false);
                      setAcknowledged(false);
                      setResult(null);
                    }}
                  />
                ))}
              </Menu>
            </View>

            <Text variant="bodySmall" style={styles.quiet}>
              The camera list comes from the journal itself, not from the registry, so events
              recorded by a camera that was later deleted can still be cleaned up.
            </Text>
          </Card.Content>
        </Card>

        <Text variant="titleMedium" style={styles.sectionHeading}>
          Preview
        </Text>

        <Card
          mode="contained"
          style={{
            backgroundColor: matched > 0 ? theme.outcomes.ALERT.container : theme.colors.surface,
          }}
        >
          <Card.Content style={styles.previewCard}>
            {preview.isPending || journalSize.isPending ? (
              <ActivityIndicator accessibilityLabel="Counting the matching entries" />
            ) : preview.isError ? (
              <Text variant="bodyMedium" style={styles.quiet}>
                The matching entries could not be counted, so nothing is offered for deletion.
                {preview.error instanceof ApiError ? ` ${preview.error.message}` : ''}
              </Text>
            ) : (
              <>
                <Text
                  variant="headlineSmall"
                  style={{
                    color: matched > 0 ? theme.outcomes.ALERT.onContainer : theme.colors.onSurface,
                    fontWeight: '800',
                  }}
                >
                  {matched === 0
                    ? 'Nothing matches'
                    : `${matched} ${matched === 1 ? 'entry' : 'entries'}`}
                </Text>
                <Text
                  variant="bodyMedium"
                  style={{
                    color: matched > 0 ? theme.outcomes.ALERT.onContainer : theme.colors.onSurface,
                  }}
                >
                  {matched === 0
                    ? 'No entry in the journal falls inside this selection, so there is nothing to delete.'
                    : `will be deleted permanently, out of ${totalEntries} in the journal.`}
                </Text>

                {preview.data && preview.data.items.length > 0 ? (
                  <>
                    <Divider style={styles.previewDivider} />
                    <Text
                      variant="bodySmall"
                      style={{
                        color: theme.outcomes.ALERT.onContainer,
                        fontWeight: '700',
                      }}
                    >
                      Most recent of them:
                    </Text>
                    <View style={styles.sample}>
                      {preview.data.items.map((entry) => (
                        <EventRow
                          key={entry.id}
                          entry={entry}
                          onPress={() => router.push(`/event/${entry.id}`)}
                        />
                      ))}
                    </View>
                  </>
                ) : null}
              </>
            )}
          </Card.Content>
        </Card>

        {everything && matched > 0 ? (
          <Card
            mode="contained"
            style={{ backgroundColor: theme.outcomes.ALERT.container }}
          >
            <Card.Content>
              <View style={styles.ackHeader}>
                <MaterialCommunityIcons
                  name="alert-octagon"
                  size={22}
                  color={theme.outcomes.ALERT.onContainer}
                />
                <Text
                  variant="titleSmall"
                  style={{ color: theme.outcomes.ALERT.onContainer, fontWeight: '800', flex: 1 }}
                >
                  This deletes the hub&apos;s entire audit trail
                </Text>
              </View>
              <Text
                variant="bodySmall"
                style={{ color: theme.outcomes.ALERT.onContainer, marginTop: 6 }}
              >
                Every recorded event disappears, including the alerts. Afterwards there is no
                record that anything was ever detected — not of intruders, and not of the
                system working correctly.
              </Text>
              <Checkbox.Item
                label="I understand, delete every entry"
                labelStyle={{ color: theme.outcomes.ALERT.onContainer }}
                status={acknowledged ? 'checked' : 'unchecked'}
                onPress={() => setAcknowledged((current) => !current)}
                disabled={purge.isPending}
                position="leading"
                style={styles.ackBox}
              />
            </Card.Content>
          </Card>
        ) : null}

        {error ? (
          <Card mode="contained" style={{ backgroundColor: theme.outcomes.ALERT.container }}>
            <Card.Content>
              <Text
                variant="bodyMedium"
                style={{ color: theme.outcomes.ALERT.onContainer }}
                selectable
              >
                {error}
              </Text>
            </Card.Content>
          </Card>
        ) : null}

        {result ? (
          <Card mode="contained" style={{ backgroundColor: theme.outcomes.KNOWN.container }}>
            <Card.Content>
              <Text
                variant="titleSmall"
                style={{ color: theme.outcomes.KNOWN.onContainer, fontWeight: '800' }}
              >
                {result.deleted === 1
                  ? '1 entry deleted'
                  : `${result.deleted} entries deleted`}
              </Text>
              <Text
                variant="bodySmall"
                style={{ color: theme.outcomes.KNOWN.onContainer, marginTop: 4 }}
              >
                {result.with_snapshot > 0
                  ? `${result.with_snapshot} of them referenced a photograph. The image FILES ` +
                    'were not deleted — they are still on the hub. Removing them is part of ' +
                    'the capture work in phase 3, and this count exists so the gap is not ' +
                    'discovered later.'
                  : 'None of them referenced a photograph, so no image file was left behind.'}
              </Text>
            </Card.Content>
          </Card>
        ) : null}

        <Button
          mode="contained"
          icon="delete-sweep"
          buttonColor={theme.colors.error}
          onPress={() => setConfirmVisible(true)}
          loading={purge.isPending}
          disabled={blocked}
          style={styles.submit}
        >
          {matched === 0
            ? 'Nothing to delete'
            : `Delete ${matched} ${matched === 1 ? 'entry' : 'entries'}`}
        </Button>

        <Text variant="bodySmall" style={styles.footnote}>
          This is a manual sweep, not an automatic retention policy. Decision D2 requires
          records to be kept no longer than necessary; this screen is the mechanism, and
          nothing calls it on a schedule yet. Scheduling it belongs with the real photograph
          capture, in phase 3.
        </Text>
      </ScrollView>

      <Portal>
        <Dialog visible={confirmVisible} onDismiss={() => setConfirmVisible(false)}>
          <Dialog.Title>
            {everything ? 'Delete the entire journal?' : `Delete ${matched} entries?`}
          </Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {everything
                ? `All ${matched} entries of this hub will be removed permanently. This cannot ` +
                  'be undone.'
                : `${matched} of the ${totalEntries} entries in the journal will be removed ` +
                  'permanently. This cannot be undone.'}
            </Text>
            <Text variant="bodySmall" style={styles.dialogFilters}>
              Selection: {RETENTION_PRESET_LABELS[filters.retention].toLowerCase()}
              {filters.cameraId ? `, camera ${filters.cameraId}` : ', any camera'}
              {filters.status ? `, outcome ${statusLabel}` : ', any outcome'}.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmVisible(false)} disabled={purge.isPending}>
              Keep them
            </Button>
            <Button
              onPress={() => void run()}
              loading={purge.isPending}
              disabled={purge.isPending}
              textColor={theme.colors.error}
            >
              Delete permanently
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    paddingBottom: 56,
    gap: 12,
  },
  intro: {
    gap: 4,
  },
  title: {
    fontWeight: '700',
  },
  subtitle: {
    opacity: 0.75,
  },
  sectionLabel: {
    fontWeight: '700',
    marginBottom: 8,
  },
  sectionHeading: {
    fontWeight: '700',
    marginTop: 8,
  },
  group: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 14,
    paddingVertical: 2,
  },
  menuRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  quiet: {
    opacity: 0.7,
  },
  previewCard: {
    gap: 4,
  },
  previewDivider: {
    marginVertical: 10,
  },
  sample: {
    gap: 10,
    marginTop: 6,
  },
  ackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  ackBox: {
    paddingHorizontal: 0,
    marginTop: 4,
  },
  submit: {
    marginTop: 8,
    borderRadius: 12,
  },
  footnote: {
    opacity: 0.6,
    marginTop: 4,
  },
  dialogFilters: {
    marginTop: 10,
    opacity: 0.75,
  },
});
