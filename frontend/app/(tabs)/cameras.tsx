/**
 * The hub's cameras.
 *
 * This screen is where "multi-camera" stops being a database feature and
 * becomes an access rule. A `camera_id` here is what a person's permissions
 * refer to and what every journal row records, so the registry decides which
 * zones exist at all: a detection from an id that is not in this list is
 * recorded as `CAMERA_UNKNOWN`, a fault.
 *
 * Each row states how many people are expected in that zone, read from the
 * people list. That number is not decoration -- it is the exact reason a
 * deletion can be refused, so showing it means the administrator sees the
 * obstacle before pressing the button rather than meeting a 409 afterwards.
 *
 * Administration only. The role gate wraps the content rather than sitting
 * inside it, so an APP_USER who types the address never mounts the hooks and
 * therefore never fires requests that would answer 403.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Divider, FAB, Text, useTheme } from 'react-native-paper';

import { RoleGate } from '../../src/auth/RoleGate';
import { CameraRow } from '../../src/cameras/CameraRow';
import { useCamerasQuery } from '../../src/cameras/useCameras';
import { usePeopleList } from '../../src/people/usePeople';
import type { AppTheme } from '../../src/theme/theme';

function CamerasContent() {
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const camerasQuery = useCamerasQuery();
  const peopleQuery = usePeopleList();

  const cameras = camerasQuery.data ?? [];

  /**
   * How many people are granted each camera.
   *
   * `undefined` when the people list could not be read, so the rows omit the
   * line instead of claiming nobody is expected anywhere -- a wrong zero here
   * would read as "this zone alerts on everyone", which is a statement about
   * the system's behaviour, not a missing detail.
   */
  const grantCounts = useMemo(() => {
    if (!peopleQuery.data) {
      return undefined;
    }
    const counts = new Map<string, number>();
    for (const person of peopleQuery.data) {
      for (const cameraId of person.allowed_cameras) {
        counts.set(cameraId, (counts.get(cameraId) ?? 0) + 1);
      }
    }
    return counts;
  }, [peopleQuery.data]);

  const disabled = cameras.filter((camera) => !camera.enabled).length;

  const refresh = () => {
    void camerasQuery.refetch();
    void peopleQuery.refetch();
  };

  const header =
    cameras.length > 0 ? (
      <View style={styles.header}>
        <Text variant="bodySmall" style={styles.countLine}>
          {cameras.length === 1 ? '1 camera' : `${cameras.length} cameras`}
          {disabled > 0 ? ` · ${disabled} disabled` : ''}
        </Text>
        <Divider style={styles.headerDivider} />
      </View>
    ) : null;

  if (camerasQuery.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" accessibilityLabel="Loading the cameras" />
      </View>
    );
  }

  if (camerasQuery.isError) {
    return (
      <View style={styles.center}>
        <MaterialCommunityIcons
          name="cloud-off-outline"
          size={48}
          color={theme.colors.onSurfaceVariant}
        />
        <Text variant="titleMedium">The cameras could not be loaded</Text>
        <Text variant="bodyMedium" style={styles.centeredText}>
          {camerasQuery.error instanceof Error
            ? camerasQuery.error.message
            : 'Unknown error.'}
        </Text>
        <Button mode="contained" onPress={() => void camerasQuery.refetch()}>
          Try again
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <FlatList
        data={cameras}
        keyExtractor={(item) => item.camera_id}
        renderItem={({ item }) => (
          <CameraRow
            camera={item}
            grantedTo={grantCounts?.get(item.camera_id) ?? (grantCounts ? 0 : undefined)}
            onPress={() => router.push(`/camera/${item.camera_id}`)}
          />
        )}
        contentContainerStyle={[
          styles.list,
          { maxWidth: theme.maxContentWidth, alignSelf: 'center', width: '100%' },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshControl={
          <RefreshControl refreshing={camerasQuery.isRefetching} onRefresh={refresh} />
        }
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={styles.center}>
            <MaterialCommunityIcons
              name="video-plus-outline"
              size={48}
              color={theme.colors.onSurfaceVariant}
            />
            <Text variant="titleMedium">No cameras registered</Text>
            <Text variant="bodyMedium" style={styles.centeredText}>
              The hub has no zones yet. Until a camera is registered, a detection reporting
              one is recorded as a fault, and nobody can be granted access to a zone that
              does not exist.
            </Text>
            <Button mode="contained" onPress={() => router.push('/camera/new')}>
              Register the first camera
            </Button>
          </View>
        }
      />

      {cameras.length > 0 ? (
        <FAB
          icon="video-plus"
          label="Add camera"
          onPress={() => router.push('/camera/new')}
          style={styles.fab}
        />
      ) : null}
    </View>
  );
}

export default function CamerasScreen() {
  return (
    <RoleGate allow={['ADMIN']}>
      <CamerasContent />
    </RoleGate>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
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
  list: {
    padding: 16,
    flexGrow: 1,
    // Clears the floating button, which would otherwise cover the last row.
    paddingBottom: 96,
  },
  header: {
    gap: 4,
    paddingBottom: 4,
  },
  countLine: {
    opacity: 0.7,
  },
  headerDivider: {
    marginTop: 6,
  },
  separator: {
    height: 10,
  },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
  },
});
