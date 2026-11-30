/**
 * Register a camera.
 *
 * Route note: this file is `camera/new.tsx` and sits beside `camera/[id].tsx`.
 * expo-router resolves a static segment before a dynamic one, so `/camera/new`
 * always reaches this screen. Unlike people, whose ids are backend-generated
 * UUIDs, a camera id is chosen by the administrator -- so `new` is a
 * genuinely reachable identifier and is therefore refused by the form below,
 * rather than being allowed to create a camera nobody could ever open.
 *
 * On success the screen goes to the new camera's detail view rather than back
 * to the list, because the next thing an administrator wants is the zone's
 * own page: nobody is expected there yet, which is the state that page
 * explains.
 */

import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

import { ApiError } from '../../src/api/client';
import type { CameraCreate } from '../../src/api/types';
import {
  CameraForm,
  emptyCameraFormValues,
  type CameraFormValues,
} from '../../src/cameras/CameraForm';
import { useCreateCamera } from '../../src/cameras/useCameras';
import type { AppTheme } from '../../src/theme/theme';

/**
 * Identifiers that would collide with a route of this group.
 *
 * `new` is the only one today. A camera called `new` would be created
 * successfully and then be permanently unreachable, because `/camera/new`
 * resolves to this form instead of to its detail page -- a dead row that
 * could not be edited or deleted from the application.
 */
const RESERVED_IDS = ['new'];

export default function NewCameraScreen() {
  const theme = useTheme<AppTheme>();
  const router = useRouter();
  const creation = useCreateCamera();

  const [values, setValues] = useState<CameraFormValues>(emptyCameraFormValues());
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);

    const cameraId = values.cameraId.trim();
    if (RESERVED_IDS.includes(cameraId)) {
      setError(
        `'${cameraId}' cannot be used as an identifier: it collides with this screen's own ` +
          'address, so the camera could never be opened again. Choose another one.',
      );
      return;
    }

    const source = values.source.trim();
    const payload: CameraCreate = {
      camera_id: cameraId,
      name: values.name.trim(),
      kind: values.kind,
      // An empty field is sent as null rather than "": the column is
      // nullable, and an empty string would be a source the hub would try to
      // open on the Raspberry Pi.
      source: source === '' ? null : source,
      enabled: values.enabled,
    };

    try {
      const created = await creation.mutateAsync(payload);
      router.replace(`/camera/${created.camera_id}`);
    } catch (caught) {
      // A 409 is the interesting case: the identifier is already taken in
      // this hub. The backend's message names it, so it is shown as-is.
      setError(
        caught instanceof ApiError ? caught.message : 'The camera could not be registered.',
      );
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: theme.maxContentWidth, alignSelf: 'center', width: '100%' },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.intro}>
          <Text variant="headlineSmall" style={styles.title}>
            Register a camera
          </Text>
          <Text variant="bodyMedium" style={styles.subtitle}>
            A camera is a zone of the hub. Registering it creates the zone people can be
            granted access to, and the identifier recorded with every event it reports.
          </Text>
        </View>

        <CameraForm
          mode="create"
          values={values}
          onChange={setValues}
          submitting={creation.isPending}
          error={error}
          submitLabel="Register camera"
          onSubmit={() => void submit()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  intro: {
    marginBottom: 16,
    gap: 4,
  },
  title: {
    fontWeight: '700',
  },
  subtitle: {
    opacity: 0.75,
  },
});
