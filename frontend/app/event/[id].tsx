/**
 * One surveillance event, in full.
 *
 * Loaded from the backend BY ID rather than from data handed over by the
 * list. That is what makes the address work on its own: reloading the page on
 * web, or opening a shared link, still shows the event. Passing the row
 * through navigation would have been less code and would break on both.
 *
 * The screen also states the PHOTO POLICY (decision D2) per event, in words.
 * A privacy guarantee nobody can see is a guarantee nobody trusts, and "was a
 * photo of me kept?" is the question a monitored person actually has.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Dialog,
  Divider,
  Portal,
  Snackbar,
  Text,
  useTheme,
} from 'react-native-paper';

import { ApiError } from '../../src/api/client';
import { OUTCOME_BY_REASON, type LogEntry } from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthContext';
import {
  formatRelative,
  formatRetentionDeadline,
  formatTimestampLong,
} from '../../src/journal/format';
import {
  useDeleteJournalEntry,
  useEventSnapshot,
  useJournalEntry,
} from '../../src/journal/useEvent';
import { REASON_TEXT, type AppTheme } from '../../src/theme/theme';

/** Reasons that name an identified person. Mirrors the backend invariant. */
const REASONS_WITH_IDENTITY = ['KNOWN', 'UNEXPECTED_ZONE'];
/**
 * Reasons for which a photo may be retained at all.
 *
 * Mirrors `SNAPSHOT_RETENTION_HOURS` after decision D5, which added the two
 * identified reasons. Before D5 this list held only the unidentified ones and
 * this screen told the user that an identified person's photo was discarded
 * -- a privacy guarantee the backend had stopped making.
 */
const REASONS_THAT_MAY_KEEP_A_PHOTO = [
  'KNOWN',
  'UNEXPECTED_ZONE',
  'INTRUDER',
  'EMPTY_WHITELIST',
];

/**
 * Explain, for this event, what happened to the photo and why.
 *
 * Derived from the event's own fields rather than from a copy of the policy
 * table, so the explanation cannot drift away from what the backend applies.
 * The three photo states are distinguished by the PAIR (`has_snapshot`,
 * `snapshot_expires_at`), not by the status: an image with no deadline is
 * kept until someone removes it, which is a different promise from one on a
 * clock, and collapsing them would misstate the one that matters.
 */
function describePhotoPolicy(entry: LogEntry): { title: string; detail: string } {
  if (entry.has_snapshot) {
    const identified = REASONS_WITH_IDENTITY.includes(entry.status);
    if (entry.snapshot_expires_at === null) {
      return {
        title: 'A photo was kept, with no automatic expiry',
        detail:
          'The person was not identified, so the image is the only record of who was ' +
          'present. Nothing deletes it on a schedule: it stays until an administrator ' +
          'removes it.',
      };
    }
    const deadline = formatRetentionDeadline(entry.snapshot_expires_at);
    const when = deadline
      ? deadline.overdue
        ? 'Its deadline has passed and it has not been removed yet — nothing runs the ' +
          'clean-up automatically on this hub.'
        : `It is scheduled for deletion ${deadline.text}.`
      : '';
    return {
      title: 'A photo was kept, on a short clock',
      detail:
        (identified
          ? 'The person was identified, and the image is kept only long enough to ' +
            'check that it really was them rather than a photograph held up to the ' +
            'camera — the system performs no liveness check. '
          : 'The image is kept for verification. ') + when,
    };
  }
  if (REASONS_THAT_MAY_KEEP_A_PHOTO.includes(entry.status)) {
    return {
      title: 'No photo available',
      detail:
        'This kind of event may retain a photo, but none is attached to this entry — ' +
        'either none was recorded, or it has already been deleted under the retention ' +
        'policy.',
    };
  }
  return {
    title: 'No photo was kept',
    detail: 'This is an equipment fault. No person was involved, so there is nothing to show.',
  };
}

/**
 * The event's photo, loaded separately from the event itself.
 *
 * A child component rather than inline code, for one mechanical reason: this
 * screen returns early while the event is loading or missing, and a hook
 * cannot sit behind an early return. Mounting it only once an event exists
 * also means the request is never issued for an event that turned out to be a
 * 404.
 *
 * The image arrives as a data URI because `<Image>` cannot send an
 * Authorization header -- see `requestImageDataUri` in the API client.
 */
function EventSnapshot({ entry }: { entry: LogEntry }) {
  const theme = useTheme<AppTheme>();
  const query = useEventSnapshot(entry.id, entry.has_snapshot);

  if (!entry.has_snapshot) {
    return null;
  }

  // A 404 is a genuine outcome, not a malfunction: the retention sweeper can
  // delete the file between this event loading and the image being asked for.
  // Reported as its own sentence, because "could not load" would read as a
  // network problem and send the operator looking in the wrong place.
  const gone = query.error instanceof ApiError && query.error.status === 404;

  return (
    <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.surface }]}>
      <View style={styles.snapshotBlock}>
        <Text variant="labelMedium" style={{ opacity: 0.6 }}>
          Captured face
        </Text>

        {query.isPending ? (
          <View style={[styles.snapshotFrame, styles.snapshotCentre]}>
            <ActivityIndicator accessibilityLabel="Loading the photo" />
          </View>
        ) : null}

        {query.isError ? (
          <View
            style={[
              styles.snapshotFrame,
              styles.snapshotCentre,
              { backgroundColor: theme.colors.surfaceVariant },
            ]}
          >
            <MaterialCommunityIcons
              name={gone ? 'image-off-outline' : 'cloud-off-outline'}
              size={32}
              color={theme.colors.onSurfaceVariant}
            />
            <Text variant="bodySmall" style={styles.centeredText}>
              {gone
                ? 'The photo is no longer on the hub. The entry still refers to it, so it ' +
                  'was removed after this event was recorded.'
                : query.error instanceof ApiError
                  ? query.error.message
                  : 'The photo could not be loaded.'}
            </Text>
            {gone ? null : (
              <Button compact onPress={() => void query.refetch()}>
                Try again
              </Button>
            )}
          </View>
        ) : null}

        {query.data ? (
          <>
            <Image
              source={{ uri: query.data }}
              style={[
                styles.snapshotFrame,
                { backgroundColor: theme.colors.surfaceVariant },
              ]}
              // Contain, never cover: a cropped face is evidence, and cover
              // would silently cut part of it to fill the frame.
              resizeMode="contain"
              accessibilityLabel={`Face recorded by camera ${entry.camera_id}`}
            />
            <Text variant="bodySmall" style={{ opacity: 0.6 }}>
              Recorded by {entry.camera_id}. This image is held on the hub and is not
              copied anywhere else.
            </Text>
          </>
        ) : null}
      </View>
    </Card>
  );
}

function DetailRow({
  icon,
  label,
  value,
  hint,
}: {
  icon: string;
  label: string;
  value: string;
  hint?: string | null;
}) {
  const theme = useTheme<AppTheme>();
  return (
    <View style={styles.detailRow}>
      <MaterialCommunityIcons
        name={icon as never}
        size={20}
        color={theme.colors.onSurfaceVariant}
        style={styles.detailIcon}
      />
      <View style={styles.detailBody}>
        <Text variant="labelMedium" style={{ opacity: 0.6 }}>
          {label}
        </Text>
        <Text variant="bodyLarge" selectable>
          {value}
        </Text>
        {hint ? (
          <Text variant="bodySmall" style={{ opacity: 0.6 }}>
            {hint}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export default function EventDetailScreen() {
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const { role } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [confirmVisible, setConfirmVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useJournalEntry(id);
  const deletion = useDeleteJournalEntry();
  const entry: LogEntry | null = query.data ?? null;

  // A 404 is told apart from a transport failure, because they mean different
  // things to the reader: the entry is gone or belongs to another hub, versus
  // the server could not be reached. Note the backend answers 404 -- not 403
  // -- for an event of another hub: a 403 would confirm the id exists, which
  // is itself information about someone else's system.
  const notFound = query.error instanceof ApiError && query.error.status === 404;
  const loadError =
    query.isError && !notFound
      ? query.error instanceof ApiError
        ? query.error.message
        : 'The event could not be loaded.'
      : null;

  const goBack = useCallback(() => {
    // Opened directly from a URL there is no history to go back to, so the
    // journal is pushed instead of leaving the user on a dead screen.
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/journal');
    }
  }, [router]);

  const remove = useCallback(async () => {
    if (!id) {
      return;
    }
    try {
      // The journal lists are invalidated by the mutation itself, after the
      // backend confirmed the deletion. Removing the row optimistically would
      // hide an entry that is still in the journal if the request failed.
      await deletion.mutateAsync(id);
      setConfirmVisible(false);
      goBack();
    } catch (caught) {
      setConfirmVisible(false);
      setNotice(
        caught instanceof ApiError ? caught.message : 'The event could not be deleted.',
      );
    }
  }, [deletion, goBack, id]);

  if (query.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" accessibilityLabel="Loading the event" />
      </View>
    );
  }

  if (notFound) {
    return (
      <View style={styles.center}>
        <MaterialCommunityIcons
          name="file-remove-outline"
          size={48}
          color={theme.colors.onSurfaceVariant}
        />
        <Text variant="titleMedium">This event is not available</Text>
        <Text variant="bodyMedium" style={styles.centeredText}>
          It was deleted, belongs to another hub, or is not one you are allowed to read.
        </Text>
        <Button mode="contained" onPress={goBack}>
          Back to the journal
        </Button>
      </View>
    );
  }

  if (loadError || !entry) {
    return (
      <View style={styles.center}>
        <MaterialCommunityIcons
          name="cloud-off-outline"
          size={48}
          color={theme.colors.onSurfaceVariant}
        />
        <Text variant="titleMedium">The event could not be loaded</Text>
        <Text variant="bodyMedium" style={styles.centeredText}>
          {loadError ?? 'Unknown error.'}
        </Text>
        <Button mode="contained" onPress={() => void query.refetch()}>
          Try again
        </Button>
      </View>
    );
  }

  const outcome = OUTCOME_BY_REASON[entry.status] ?? 'FAULT';
  const style = theme.outcomes[outcome];
  const text = REASON_TEXT[entry.status] ?? {
    title: entry.status,
    description: 'Unrecognised status reported by the backend.',
  };
  const photo = describePhotoPolicy(entry);
  const relative = formatRelative(entry.timestamp);

  return (
    <>
      <ScrollView
        contentContainerStyle={[
          styles.page,
          { maxWidth: theme.maxContentWidth, alignSelf: 'center', width: '100%' },
        ]}
      >
        <Card
          mode="contained"
          style={[styles.banner, { backgroundColor: style.container }]}
        >
          <View style={styles.bannerInner}>
            <MaterialCommunityIcons
              name={style.icon as never}
              size={34}
              color={style.onContainer}
            />
            <View style={styles.bannerText}>
              <Text
                variant="labelLarge"
                style={{ color: style.onContainer, fontWeight: '800' }}
              >
                {style.label.toUpperCase()}
              </Text>
              <Text
                variant="titleMedium"
                style={{ color: style.onContainer, fontWeight: '700' }}
              >
                {text.title}
              </Text>
              <Text variant="bodySmall" style={{ color: style.onContainer }}>
                {text.description}
              </Text>
            </View>
          </View>
        </Card>

        <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.cardInner}>
            <DetailRow
              icon="clock-outline"
              label="When"
              value={formatTimestampLong(entry.timestamp)}
              hint={relative}
            />
            <Divider />
            <DetailRow icon="video-outline" label="Camera" value={entry.camera_id} />
            <Divider />
            <DetailRow
              icon="account-outline"
              label="Person"
              value={entry.user_name ?? 'No person involved'}
              hint={
                entry.user_id
                  ? null
                  : REASONS_WITH_IDENTITY.includes(entry.status)
                    ? null
                    : 'This kind of event never names a person.'
              }
            />
          </View>
        </Card>

        <EventSnapshot entry={entry} />

        <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.cardInner}>
            <DetailRow
              icon={entry.has_snapshot ? 'camera' : 'camera-off-outline'}
              label="Photo"
              value={photo.title}
              hint={photo.detail}
            />
          </View>
        </Card>

        <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.surface }]}>
          <View style={styles.cardInner}>
            <DetailRow
              icon="identifier"
              label="Event reference"
              value={entry.id}
              hint={`Recorded reason: ${entry.status} · Hub: ${entry.hub_id}`}
            />
          </View>
        </Card>

        {role === 'ADMIN' ? (
          <Button
            mode="outlined"
            icon="trash-can-outline"
            textColor={theme.outcomes.ALERT.accent}
            onPress={() => setConfirmVisible(true)}
            style={styles.deleteButton}
          >
            Delete this event
          </Button>
        ) : null}

        <Text variant="bodySmall" style={styles.footnote}>
          Entries are evidence: they are written by the hub and never edited. Deleting one
          is permanent.
        </Text>
      </ScrollView>

      <Portal>
        <Dialog visible={confirmVisible} onDismiss={() => setConfirmVisible(false)}>
          <Dialog.Title>Delete this event?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This removes one entry from the surveillance journal and cannot be undone.
              {entry.has_snapshot
                ? ' The photo file stays on the hub: deleting the entry does not delete the image.'
                : ''}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmVisible(false)} disabled={deletion.isPending}>
              Keep it
            </Button>
            <Button
              onPress={() => void remove()}
              loading={deletion.isPending}
              disabled={deletion.isPending}
              textColor={theme.outcomes.ALERT.accent}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar visible={notice !== null} onDismiss={() => setNotice(null)} duration={6000}>
        {notice ?? ''}
      </Snackbar>
    </>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
  },
  centeredText: {
    textAlign: 'center',
    opacity: 0.7,
  },
  page: {
    padding: 16,
    gap: 12,
  },
  banner: {
    borderRadius: 16,
  },
  bannerInner: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    alignItems: 'center',
  },
  bannerText: {
    flex: 1,
    gap: 2,
  },
  card: {
    borderRadius: 16,
  },
  cardInner: {
    paddingVertical: 4,
  },
  snapshotBlock: {
    padding: 16,
    gap: 10,
  },
  snapshotFrame: {
    width: '100%',
    // Fixed height so the card does not jump when the image finishes loading.
    // A frame that resized on arrival would move the delete button under the
    // reader's finger.
    height: 260,
    borderRadius: 12,
  },
  snapshotCentre: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
  },
  detailRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  detailIcon: {
    marginTop: 2,
  },
  detailBody: {
    flex: 1,
    gap: 2,
  },
  deleteButton: {
    marginTop: 4,
  },
  footnote: {
    opacity: 0.55,
    textAlign: 'center',
    paddingHorizontal: 16,
    paddingTop: 4,
  },
});
