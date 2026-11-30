/**
 * One camera: its settings, who is expected in that zone, what it has
 * recorded, and its deletion.
 *
 * Loaded from its own id rather than from data handed over by the list, so
 * reloading the page on web -- or opening a link someone sent -- works.
 *
 * Two things on this page exist because of a backend refusal, and showing
 * them turns an error into something the administrator can act on:
 *
 * - **Deletion is blocked while anyone is granted this camera.** The backend
 *   answers 409 and says how many people, deliberately refusing to silently
 *   strip the camera from their permissions -- in a surveillance system a
 *   quiet change to who is expected where is worse than a clear error. This
 *   screen lists those people, each a tap away from their own page, so the
 *   obstacle is visible before the button is pressed.
 *
 * - **A zone nobody is granted alerts on everyone.** That is correct
 *   behaviour, not a bug, but it is surprising enough to be worth stating on
 *   the page rather than discovered through a stream of alerts.
 *
 * The recent activity list answers the question an operator actually has
 * about a camera: is it reporting anything at all? A registered camera that
 * has recorded nothing is either unplugged, misconfigured, or watching a
 * corridor nobody uses, and the difference matters during the demonstration.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Banner,
  Button,
  Card,
  Dialog,
  Divider,
  Portal,
  Snackbar,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import { ApiError, logs as logsApi } from '../../src/api/client';
import { queryKeys } from '../../src/api/queryClient';
import {
  CameraForm,
  cameraToFormValues,
  diffCamera,
  type CameraFormValues,
} from '../../src/cameras/CameraForm';
import { CAMERA_KINDS } from '../../src/cameras/kinds';
import { useCamera, useDeleteCamera, useUpdateCamera } from '../../src/cameras/useCameras';
import { EventRow } from '../../src/journal/EventRow';
import { usePeopleList } from '../../src/people/usePeople';
import type { AppTheme } from '../../src/theme/theme';

/** How many recent events to show. Enough to tell "reporting" from "silent". */
const RECENT_LIMIT = 5;

export default function CameraDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme<AppTheme>();
  const router = useRouter();

  const [values, setValues] = useState<CameraFormValues | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const query = useCamera(id);
  const update = useUpdateCamera();
  const removal = useDeleteCamera();
  const peopleQuery = usePeopleList();

  const recent = useQuery({
    queryKey: queryKeys.journalByCamera(id ?? ''),
    queryFn: () => logsApi.list({ camera_id: id as string, limit: RECENT_LIMIT, offset: 0 }),
    enabled: Boolean(id),
  });

  const camera = query.data ?? null;
  const submitting = update.isPending || removal.isPending;

  /**
   * Which camera the form was filled in from.
   *
   * Seeded ONCE per camera, not on every arriving response: a cached query
   * hands back a new object after each background refetch -- on web, simply
   * returning to the browser tab triggers one -- so re-seeding every time
   * would silently discard half-typed edits. Setting this to `null` is the
   * explicit request for a re-seed, which is what a successful save does.
   */
  const seededFor = useRef<string | null>(null);

  useEffect(() => {
    if (camera && seededFor.current !== camera.camera_id) {
      seededFor.current = camera.camera_id;
      setValues(cameraToFormValues(camera));
    }
  }, [camera]);

  const changes = useMemo(
    () => (camera && values ? diffCamera(camera, values) : {}),
    [camera, values],
  );
  const unchanged = Object.keys(changes).length === 0;

  /** The people expected in this zone -- exactly what blocks a deletion. */
  const expectedHere = useMemo(() => {
    if (!peopleQuery.data || !id) {
      return null;
    }
    return peopleQuery.data.filter((person) => person.allowed_cameras.includes(id));
  }, [peopleQuery.data, id]);

  const save = async () => {
    if (!camera || !values || unchanged) {
      return;
    }
    setSaveError(null);
    try {
      await update.mutateAsync({ cameraId: camera.camera_id, changes });
      // Re-read rather than patched from the response, for the same reason
      // the people screen does it: the stored row is the authority on what
      // was actually persisted.
      seededFor.current = null;
      await query.refetch();
      setNotice('Changes saved.');
    } catch (caught) {
      setSaveError(caught instanceof ApiError ? caught.message : 'The changes were not saved.');
    }
  };

  const remove = async () => {
    if (!camera) {
      return;
    }
    setConfirmVisible(false);
    setSaveError(null);
    try {
      await removal.mutateAsync(camera.camera_id);
      router.replace('/(tabs)/cameras');
    } catch (caught) {
      // The 409 lands here: the camera is still granted to someone. The
      // backend's message names how many, so it is shown as-is rather than
      // reworded into something less precise.
      setSaveError(
        caught instanceof ApiError ? caught.message : 'The camera could not be deleted.',
      );
    }
  };

  if (query.isPending && !camera) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" accessibilityLabel="Loading the camera" />
      </View>
    );
  }

  if (query.isError || !camera || !values) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <View style={styles.center}>
        <MaterialCommunityIcons
          name="video-off-outline"
          size={48}
          color={theme.colors.onSurfaceVariant}
        />
        <Text variant="titleMedium">
          {notFound ? 'This camera is not registered' : 'This camera could not be loaded'}
        </Text>
        <Text variant="bodyMedium" style={styles.centeredText}>
          {notFound
            ? 'No camera with this identifier exists in the hub. It may have been deleted.'
            : query.error instanceof ApiError
              ? query.error.message
              : 'No data was returned for this identifier.'}
        </Text>
        {notFound ? null : (
          <Button mode="contained" onPress={() => void query.refetch()}>
            Try again
          </Button>
        )}
        <Button onPress={() => router.replace('/(tabs)/cameras')}>Back to the list</Button>
      </View>
    );
  }

  const kind = CAMERA_KINDS[camera.kind];
  const style = camera.enabled ? theme.outcomes.KNOWN : theme.outcomes.FAULT;
  const blockedByPeople = expectedHere !== null && expectedHere.length > 0;

  return (
    <>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: theme.maxContentWidth, alignSelf: 'center', width: '100%' },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
          <Card.Content style={styles.headerCard}>
            <Text variant="headlineSmall" style={styles.name}>
              {camera.name}
            </Text>

            <View style={styles.headerLine}>
              <MaterialCommunityIcons
                name={kind?.icon as never}
                size={18}
                color={theme.colors.onSurfaceVariant}
              />
              <Text variant="bodyMedium" style={styles.headerMeta}>
                {kind?.label ?? camera.kind}
              </Text>
              <Text style={styles.dot}>·</Text>
              <Text variant="bodyMedium" style={styles.headerMeta} selectable>
                {camera.camera_id}
              </Text>
            </View>

            <View style={[styles.stateBox, { backgroundColor: style.container }]}>
              <MaterialCommunityIcons
                name={camera.enabled ? 'video-check-outline' : 'video-off-outline'}
                size={20}
                color={style.onContainer}
              />
              <Text variant="bodySmall" style={{ color: style.onContainer, flex: 1 }}>
                {camera.enabled
                  ? 'This camera takes part in surveillance. Faces it sees are classified ' +
                    'against the people expected in this zone.'
                  : 'This camera is disabled, so the zone is not watched. A detection ' +
                    'arriving from it is recorded as a fault rather than ignored, which is ' +
                    'why the gap stays visible in the journal.'}
              </Text>
            </View>
          </Card.Content>
        </Card>

        {expectedHere !== null && expectedHere.length === 0 ? (
          <Banner visible icon="account-alert-outline" style={styles.banner}>
            Nobody is granted this zone, so every face seen here raises an alert — including
            people enrolled in the hub for other zones. That is correct for a perimeter
            camera, and wrong for a doorway people are meant to use.
          </Banner>
        ) : null}

        <Text variant="titleMedium" style={styles.sectionHeading}>
          Settings
        </Text>
        <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
          <Card.Content>
            <CameraForm
              mode="edit"
              values={values}
              onChange={setValues}
              submitting={submitting}
              error={saveError}
              submitLabel="Save changes"
              onSubmit={() => void save()}
              unchanged={unchanged}
              originalEnabled={camera.enabled}
            />
          </Card.Content>
        </Card>

        <Text variant="titleMedium" style={styles.sectionHeading}>
          Expected in this zone
        </Text>
        <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
          <Card.Content style={styles.listCard}>
            {expectedHere === null ? (
              <Text variant="bodyMedium" style={styles.quiet}>
                The list of people could not be read, so who is expected here is unknown.
              </Text>
            ) : expectedHere.length === 0 ? (
              <Text variant="bodyMedium" style={styles.quiet}>
                Nobody. Grant this camera from a person&apos;s own page to make them expected
                here.
              </Text>
            ) : (
              <>
                <Text variant="bodySmall" style={styles.quiet}>
                  {expectedHere.length === 1
                    ? '1 person is expected here.'
                    : `${expectedHere.length} people are expected here.`}{' '}
                  This camera cannot be deleted while that is true.
                </Text>
                {expectedHere.map((person) => (
                  <TouchableRipple
                    key={person.id}
                    onPress={() => router.push(`/person/${person.id}`)}
                    style={styles.personRow}
                  >
                    <View style={styles.personInner}>
                      <MaterialCommunityIcons
                        name={person.has_embedding ? 'account-check' : 'account-alert'}
                        size={20}
                        color={
                          person.has_embedding
                            ? theme.colors.onSurfaceVariant
                            : theme.outcomes.FAULT.accent
                        }
                      />
                      <View style={styles.personBody}>
                        <Text variant="bodyLarge">{person.name}</Text>
                        {person.has_embedding ? null : (
                          <Text
                            variant="bodySmall"
                            style={{ color: theme.outcomes.FAULT.accent }}
                          >
                            No face enrolled — cannot be recognised here
                          </Text>
                        )}
                      </View>
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={20}
                        color={theme.colors.onSurfaceVariant}
                      />
                    </View>
                  </TouchableRipple>
                ))}
              </>
            )}
          </Card.Content>
        </Card>

        <Text variant="titleMedium" style={styles.sectionHeading}>
          Recent activity
        </Text>
        {recent.isPending ? (
          <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
            <Card.Content>
              <ActivityIndicator accessibilityLabel="Loading recent events" />
            </Card.Content>
          </Card>
        ) : recent.isError ? (
          <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
            <Card.Content>
              <Text variant="bodyMedium" style={styles.quiet}>
                The recent events could not be read.
              </Text>
            </Card.Content>
          </Card>
        ) : (recent.data?.items.length ?? 0) === 0 ? (
          <Card mode="contained" style={{ backgroundColor: theme.colors.surface }}>
            <Card.Content>
              <Text variant="bodyMedium" style={styles.quiet}>
                This camera has recorded nothing yet. On a camera that should be watching a
                used doorway, that usually means the stream never opened rather than that
                nobody walked past.
              </Text>
            </Card.Content>
          </Card>
        ) : (
          <View style={styles.history}>
            <Text variant="bodySmall" style={styles.quiet}>
              {recent.data!.total === 1
                ? '1 event recorded by this camera.'
                : `${recent.data!.total} events recorded by this camera.`}
              {recent.data!.total > (recent.data?.items.length ?? 0)
                ? ` Showing the latest ${recent.data?.items.length}.`
                : ''}
            </Text>
            {recent.data!.items.map((entry) => (
              <EventRow
                key={entry.id}
                entry={entry}
                onPress={() => router.push(`/event/${entry.id}`)}
              />
            ))}
            {recent.data!.total > (recent.data?.items.length ?? 0) ? (
              <Button mode="outlined" onPress={() => router.push('/(tabs)/journal')}>
                See the whole journal
              </Button>
            ) : null}
          </View>
        )}

        <Divider style={styles.dangerDivider} />

        <Text
          variant="titleMedium"
          style={[styles.sectionHeading, { color: theme.colors.error }]}
        >
          Irreversible actions
        </Text>

        <Button
          mode="outlined"
          icon="video-off"
          textColor={theme.colors.error}
          disabled={submitting}
          onPress={() => setConfirmVisible(true)}
          style={styles.dangerButton}
        >
          Delete this camera
        </Button>

        <Text variant="bodySmall" style={styles.dangerNote}>
          Deleting a camera removes the zone. Its recorded events stay in the journal, because
          removing them would destroy the audit trail — they keep naming this identifier even
          though it is no longer registered, which is why the journal filter still offers it.
          {blockedByPeople
            ? ' The deletion will be refused while anyone is still granted this zone.'
            : ''}
          {' '}
          To stop watching this zone without losing the registration, switch surveillance off
          above instead.
        </Text>
      </ScrollView>

      <Portal>
        <Dialog visible={confirmVisible} onDismiss={() => setConfirmVisible(false)}>
          <Dialog.Title>Delete this camera?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {camera.name} will be removed from the hub. Its recorded events stay in the
              journal. This cannot be undone.
            </Text>
            {blockedByPeople ? (
              <Text
                variant="bodyMedium"
                style={[styles.dialogWarning, { color: theme.colors.error }]}
              >
                {expectedHere!.length === 1
                  ? '1 person is still granted this zone, so the request will be refused.'
                  : `${expectedHere!.length} people are still granted this zone, so the ` +
                    'request will be refused.'}{' '}
                Remove it from their permissions first.
              </Text>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmVisible(false)} disabled={removal.isPending}>
              Keep it
            </Button>
            <Button
              onPress={() => void remove()}
              loading={removal.isPending}
              disabled={removal.isPending}
              textColor={theme.colors.error}
            >
              Delete camera
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar visible={notice !== null} onDismiss={() => setNotice(null)} duration={4000}>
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
  content: {
    padding: 16,
    paddingBottom: 56,
    gap: 12,
  },
  headerCard: {
    gap: 8,
  },
  name: {
    fontWeight: '700',
  },
  headerLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  headerMeta: {
    opacity: 0.75,
  },
  dot: {
    opacity: 0.4,
  },
  stateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    marginTop: 4,
  },
  banner: {
    borderRadius: 12,
  },
  sectionHeading: {
    fontWeight: '700',
    marginTop: 8,
  },
  listCard: {
    gap: 6,
  },
  personRow: {
    borderRadius: 10,
    marginHorizontal: -8,
  },
  personInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  personBody: {
    flex: 1,
    gap: 1,
  },
  history: {
    gap: 10,
  },
  quiet: {
    opacity: 0.7,
  },
  dangerDivider: {
    marginTop: 16,
  },
  dangerButton: {
    borderRadius: 12,
  },
  dangerNote: {
    opacity: 0.7,
  },
  dialogWarning: {
    marginTop: 12,
    fontWeight: '700',
  },
});
