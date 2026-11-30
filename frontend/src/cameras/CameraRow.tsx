/**
 * One camera in the list.
 *
 * The disabled state is presented as a CONSEQUENCE, not as a greyed-out row.
 * A camera that is switched off is a zone nobody is watching, and the
 * backend treats a detection from it as `CAMERA_DISABLED`, which is a FAULT
 * rather than a silent drop. Rendering it as merely inactive would hide the
 * one fact an administrator needs: that part of the perimeter is dark.
 *
 * As everywhere in this app, colour is never the only carrier of meaning:
 * each row has an icon and a word, so it stays readable for colour-blind
 * users and in the grayscale figures printed in the thesis.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Text, TouchableRipple, useTheme } from 'react-native-paper';

import type { Camera } from '../api/types';
import { CAMERA_KINDS } from './kinds';
import type { AppTheme } from '../theme/theme';

export function CameraRow({
  camera,
  /** How many people are granted this camera, when known. */
  grantedTo,
  onPress,
}: {
  camera: Camera;
  grantedTo?: number;
  onPress: () => void;
}) {
  const theme = useTheme<AppTheme>();
  const kind = CAMERA_KINDS[camera.kind];
  // A working camera is presented with the "expected" style, a disabled one
  // with the fault style -- the same vocabulary the journal uses, so the two
  // screens cannot disagree about what amber means.
  const style = camera.enabled ? theme.outcomes.KNOWN : theme.outcomes.FAULT;

  return (
    <Card mode="contained" style={[styles.card, { backgroundColor: theme.colors.surface }]}>
      <TouchableRipple onPress={onPress} style={styles.ripple} borderless>
        <View style={styles.row}>
          <View style={[styles.badge, { backgroundColor: style.container }]}>
            <MaterialCommunityIcons
              name={kind?.icon as never}
              size={22}
              color={style.onContainer}
            />
          </View>

          <View style={styles.body}>
            <Text variant="titleMedium" style={styles.name} numberOfLines={1}>
              {camera.name}
            </Text>

            <Text variant="bodySmall" style={styles.meta} numberOfLines={1}>
              {camera.camera_id} · {kind?.label ?? camera.kind}
              {camera.source ? ` · ${camera.source}` : ''}
            </Text>

            <View style={styles.stateLine}>
              <MaterialCommunityIcons
                name={camera.enabled ? 'video-check-outline' : 'video-off-outline'}
                size={14}
                color={style.accent}
              />
              <Text variant="labelSmall" style={{ color: style.accent, fontWeight: '700' }}>
                {camera.enabled ? 'Watching' : 'Disabled — this zone is not watched'}
              </Text>
            </View>

            {grantedTo !== undefined ? (
              <Text variant="bodySmall" style={styles.granted} numberOfLines={1}>
                {grantedTo === 0
                  ? 'Nobody is expected here, so every face raises an alert'
                  : `Expected: ${grantedTo} ${grantedTo === 1 ? 'person' : 'people'}`}
              </Text>
            ) : null}
          </View>

          <MaterialCommunityIcons
            name="chevron-right"
            size={22}
            color={theme.colors.onSurfaceVariant}
          />
        </View>
      </TouchableRipple>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  ripple: {
    borderRadius: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontWeight: '700',
  },
  meta: {
    opacity: 0.65,
  },
  stateLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  granted: {
    opacity: 0.65,
  },
});
