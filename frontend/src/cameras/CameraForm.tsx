/**
 * The camera form, shared by registration and editing.
 *
 * It mirrors the backend's rules so a refusal is visible BEFORE the request
 * is sent. The mirror is honest about what it is: the backend remains the
 * only authority -- it validates the identifier pattern, rejects a duplicate
 * with 409 and refuses an empty update with 400. This file only means the
 * administrator does not have to learn those rules from error codes.
 *
 * The one rule that is NOT mirrored is deletion being blocked while the
 * camera is granted to someone. Deciding that here would need a count that
 * can be stale by the time the button is pressed, so it stays with the
 * backend's 409 and its message is shown as-is.
 */

import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  HelperText,
  RadioButton,
  Switch,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';

import type { Camera, CameraKind, CameraUpdate } from '../api/types';
import {
  CAMERA_KINDS,
  CAMERA_KIND_ORDER,
  suggestCameraId,
  validateCameraId,
} from './kinds';
import type { AppTheme } from '../theme/theme';

export interface CameraFormValues {
  cameraId: string;
  name: string;
  kind: CameraKind;
  source: string;
  enabled: boolean;
  /**
   * Whether the identifier was typed by hand.
   *
   * While false, the identifier follows the name automatically. One explicit
   * edit stops that for good -- an identifier that kept re-deriving itself
   * after being corrected would be infuriating, and worse, the administrator
   * would not notice it had changed back.
   */
  cameraIdTouched: boolean;
}

export function emptyCameraFormValues(): CameraFormValues {
  return {
    cameraId: '',
    name: '',
    kind: 'USB',
    source: '',
    // A camera is registered to be used. Registering one switched off would
    // create a zone that reports faults from the moment it exists.
    enabled: true,
    cameraIdTouched: false,
  };
}

export function cameraToFormValues(camera: Camera): CameraFormValues {
  return {
    cameraId: camera.camera_id,
    name: camera.name,
    kind: camera.kind,
    source: camera.source ?? '',
    enabled: camera.enabled,
    cameraIdTouched: true,
  };
}

/**
 * Only the fields that actually changed.
 *
 * Sending the whole object would work, but a partial update is what makes the
 * backend's `exclude_unset` meaningful -- and it keeps "Save" disabled when
 * nothing was edited, so the administrator is never told a change was saved
 * when none was made.
 */
export function diffCamera(camera: Camera, values: CameraFormValues): CameraUpdate {
  const changes: CameraUpdate = {};
  const name = values.name.trim();
  const source = values.source.trim();

  if (name !== camera.name) {
    changes.name = name;
  }
  if (values.kind !== camera.kind) {
    changes.kind = values.kind;
  }
  // An emptied field is sent as null, not "": the column is nullable, and an
  // empty string would be a source the hub would try to open.
  const normalisedSource = source === '' ? null : source;
  if (normalisedSource !== (camera.source ?? null)) {
    changes.source = normalisedSource;
  }
  if (values.enabled !== camera.enabled) {
    changes.enabled = values.enabled;
  }
  return changes;
}

/** `null` when the form may be submitted, otherwise why it may not. */
export function validateCameraForm(
  values: CameraFormValues,
  mode: 'create' | 'edit',
): string | null {
  if (values.name.trim() === '') {
    return 'A name is required.';
  }
  if (mode === 'create') {
    return validateCameraId(values.cameraId);
  }
  return null;
}

export function CameraForm({
  mode,
  values,
  onChange,
  submitting,
  error,
  submitLabel,
  onSubmit,
  unchanged,
  /** The camera's current state, so the enable switch can explain the change. */
  originalEnabled,
}: {
  mode: 'create' | 'edit';
  values: CameraFormValues;
  onChange: (next: CameraFormValues) => void;
  submitting: boolean;
  error: string | null;
  submitLabel: string;
  onSubmit: () => void;
  unchanged?: boolean;
  originalEnabled?: boolean;
}) {
  const theme = useTheme<AppTheme>();
  const kind = CAMERA_KINDS[values.kind];

  const idProblem = mode === 'create' ? validateCameraId(values.cameraId) : null;
  // Shown only once something has been typed, so an untouched form does not
  // open covered in red.
  const showIdProblem = Boolean(idProblem) && values.cameraId !== '';
  const blocked = validateCameraForm(values, mode) !== null;

  const setName = (name: string) => {
    onChange({
      ...values,
      name,
      // The identifier follows the name until it is edited by hand, and never
      // afterwards. On an existing camera it is immutable anyway.
      cameraId:
        mode === 'create' && !values.cameraIdTouched ? suggestCameraId(name) : values.cameraId,
    });
  };

  const disablingNow = mode === 'edit' && originalEnabled === true && !values.enabled;

  return (
    <View style={styles.form}>
      <TextInput
        mode="outlined"
        label="Name"
        value={values.name}
        onChangeText={setName}
        placeholder="Front Entrance"
        autoCapitalize="words"
        disabled={submitting}
      />
      <HelperText type="info" visible>
        What the journal shows instead of the raw identifier.
      </HelperText>

      {mode === 'create' ? (
        <>
          <TextInput
            mode="outlined"
            label="Identifier"
            value={values.cameraId}
            onChangeText={(cameraId) =>
              onChange({ ...values, cameraId, cameraIdTouched: true })
            }
            placeholder="cam_entrance"
            autoCapitalize="none"
            autoCorrect={false}
            error={showIdProblem}
            disabled={submitting}
          />
          <HelperText type={showIdProblem ? 'error' : 'info'} visible>
            {showIdProblem
              ? (idProblem as string)
              : 'Suggested from the name. Used in permissions and in every recorded event, ' +
                'so it cannot be changed later.'}
          </HelperText>
        </>
      ) : (
        <View style={[styles.frozen, { backgroundColor: theme.colors.surfaceVariant }]}>
          <MaterialCommunityIcons
            name="lock-outline"
            size={18}
            color={theme.colors.onSurfaceVariant}
          />
          <View style={styles.frozenBody}>
            <Text variant="labelMedium" style={{ opacity: 0.7 }}>
              Identifier
            </Text>
            <Text variant="bodyLarge" selectable>
              {values.cameraId}
            </Text>
            <Text variant="bodySmall" style={{ opacity: 0.7 }}>
              Fixed for the life of the camera. It is written into every person's permissions
              and into every event already recorded, so changing it would invalidate those
              permissions and orphan the recorded history. Change the name instead.
            </Text>
          </View>
        </View>
      )}

      <Text variant="titleSmall" style={styles.sectionLabel}>
        Connection
      </Text>

      <View style={[styles.kindGroup, { borderColor: theme.colors.outlineVariant }]}>
        {CAMERA_KIND_ORDER.map((option) => {
          const presentation = CAMERA_KINDS[option];
          const selected = values.kind === option;
          return (
            <TouchableRipple
              key={option}
              onPress={() => onChange({ ...values, kind: option })}
              disabled={submitting}
            >
              <View style={styles.kindRow}>
                <RadioButton
                  value={option}
                  status={selected ? 'checked' : 'unchecked'}
                  onPress={() => onChange({ ...values, kind: option })}
                  disabled={submitting}
                />
                <MaterialCommunityIcons
                  name={presentation.icon as never}
                  size={20}
                  color={theme.colors.onSurfaceVariant}
                />
                <View style={styles.kindBody}>
                  <Text variant="bodyLarge">{presentation.label}</Text>
                  <Text variant="bodySmall" style={{ opacity: 0.7 }}>
                    {presentation.summary}
                  </Text>
                </View>
              </View>
            </TouchableRipple>
          );
        })}
      </View>

      <TextInput
        mode="outlined"
        label={kind.sourceLabel}
        value={values.source}
        onChangeText={(source) => onChange({ ...values, source })}
        placeholder={kind.sourcePlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
        disabled={submitting}
        style={styles.sourceInput}
      />
      <HelperText
        type={kind.sourceEssential && values.source.trim() === '' ? 'error' : 'info'}
        visible
      >
        {kind.sourceEssential && values.source.trim() === ''
          ? 'Without a URL this camera has no stream to open. It can be saved and filled in ' +
            'later, but until then it watches nothing.'
          : kind.sourceHelp}
      </HelperText>

      <Text variant="titleSmall" style={styles.sectionLabel}>
        Surveillance
      </Text>

      <View style={[styles.switchRow, { borderColor: theme.colors.outlineVariant }]}>
        <View style={styles.switchBody}>
          <Text variant="bodyLarge">{values.enabled ? 'Watching' : 'Disabled'}</Text>
          <Text variant="bodySmall" style={{ opacity: 0.7 }}>
            {values.enabled
              ? 'The hub reads frames from this camera and classifies the faces it sees.'
              : 'The hub stops classifying faces here. A detection arriving from a disabled ' +
                'camera is recorded as a fault, not ignored, so the gap is visible in the ' +
                'journal rather than silent.'}
          </Text>
        </View>
        <Switch
          value={values.enabled}
          onValueChange={(enabled) => onChange({ ...values, enabled })}
          disabled={submitting}
        />
      </View>

      {disablingNow ? (
        <View style={[styles.warning, { backgroundColor: theme.outcomes.FAULT.container }]}>
          <MaterialCommunityIcons
            name="video-off-outline"
            size={20}
            color={theme.outcomes.FAULT.onContainer}
          />
          <Text
            variant="bodySmall"
            style={{ color: theme.outcomes.FAULT.onContainer, flex: 1 }}
          >
            Saving this stops surveillance in this zone. People expected here are no longer
            recognised, and an intruder crossing it is not reported as one.
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={[styles.warning, { backgroundColor: theme.outcomes.ALERT.container }]}>
          <MaterialCommunityIcons
            name="alert-circle-outline"
            size={20}
            color={theme.outcomes.ALERT.onContainer}
          />
          <Text
            variant="bodySmall"
            style={{ color: theme.outcomes.ALERT.onContainer, flex: 1 }}
            selectable
          >
            {error}
          </Text>
        </View>
      ) : null}

      <Button
        mode="contained"
        onPress={onSubmit}
        loading={submitting}
        disabled={submitting || blocked || unchanged === true}
        style={styles.submit}
      >
        {submitLabel}
      </Button>

      {unchanged === true && !submitting ? (
        <Text variant="bodySmall" style={styles.unchangedNote}>
          Nothing has been changed yet.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 2,
  },
  sectionLabel: {
    fontWeight: '700',
    marginTop: 14,
    marginBottom: 6,
  },
  frozen: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    marginTop: 4,
  },
  frozenBody: {
    flex: 1,
    gap: 2,
  },
  kindGroup: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  kindRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 14,
    paddingVertical: 6,
  },
  kindBody: {
    flex: 1,
    gap: 1,
  },
  sourceInput: {
    marginTop: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  switchBody: {
    flex: 1,
    gap: 2,
  },
  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    marginTop: 12,
  },
  submit: {
    marginTop: 16,
    borderRadius: 12,
  },
  unchangedNote: {
    textAlign: 'center',
    opacity: 0.6,
    marginTop: 8,
  },
});
