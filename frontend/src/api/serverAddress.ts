/**
 * The hub's address, chosen at RUN time rather than at build time.
 *
 * Why this file exists: `EXPO_PUBLIC_API_URL` is inlined by Expo when the
 * bundle is built. On the laptop that is invisible, because the backend is on
 * the same machine. On an installed APK it means the Raspberry Pi's address
 * is baked into the binary -- the router hands the Pi a different lease, or
 * the demonstration happens on a different network, and the only fix is to
 * rebuild and reinstall the app. For a thesis demonstration that is a
 * single-point failure sitting on a detail nobody controls.
 *
 * So the stored value WINS over the build-time default, and the build-time
 * default remains the fallback for the laptop, where it is correct and saves
 * typing.
 *
 * The value is deliberately editable before sign-in. An address that is
 * wrong makes login itself impossible, so a settings screen reachable only
 * after signing in would be unreachable exactly when it is needed.
 *
 * NOT a secret: this is a LAN address, and storing it in the OS keystore is
 * only a way to avoid adding a second storage dependency for one short
 * string. Nothing here should be read as "the address is confidential".
 */

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/** SecureStore keys accept alphanumerics plus `.`, `-` and `_`. */
const ADDRESS_KEY = 'surveillance.api.address';

/**
 * Assumed when the user types a bare host or IP with no port.
 *
 * Applied only in that case -- see `normaliseServerAddress`. Guessing a port
 * for an address whose scheme was written out would override a deliberate
 * choice, for instance a hub published on port 80 behind a reverse proxy.
 */
const DEFAULT_BACKEND_PORT = '8000';

const isWeb = Platform.OS === 'web';

function webStorage(): Storage | null {
  // Guarded rather than assumed: during server-side rendering of the web
  // build there is no `window`, and touching it would crash the bundle.
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
}

export interface AddressValidation {
  /** The address to store and use, normalised. Null when invalid. */
  value: string | null;
  /** Why it was rejected, phrased for the person typing it. */
  error: string | null;
  /**
   * True when normalisation CHANGED what was typed (added a scheme, added the
   * default port, removed a trailing slash).
   *
   * The caller shows the result back to the user when this is set. Silently
   * storing something different from what was typed is how "I entered the
   * right address and it still fails" happens: the user is debugging a value
   * they cannot see.
   */
  adjusted: boolean;
}

/**
 * Validate and normalise a typed address.
 *
 * Rejections are specific on purpose. "Invalid address" sends someone
 * checking their network; "add http:// or https://" tells them what to fix.
 */
export function normaliseServerAddress(input: string): AddressValidation {
  const trimmed = input.trim();
  if (!trimmed) {
    return { value: null, error: 'Enter the hub address.', adjusted: false };
  }

  const hadScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const candidate = hadScheme ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      value: null,
      error: 'That is not a usable address. Example: 192.168.1.50:8000',
      adjusted: false,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      value: null,
      error: `Only http and https are supported, not ${parsed.protocol.replace(':', '')}.`,
      adjusted: false,
    };
  }

  if (!parsed.hostname) {
    return { value: null, error: 'The address has no host.', adjusted: false };
  }

  if (parsed.search || parsed.hash) {
    // A query string or fragment on an API base address is always a
    // copy-paste accident, and appending `/api/logs/` to it would produce a
    // URL that fails in a way nothing explains.
    return {
      value: null,
      error: 'Remove the ? or # part — this is a base address, not a page link.',
      adjusted: false,
    };
  }

  // Only when the user typed a bare host. See DEFAULT_BACKEND_PORT.
  if (!parsed.port && !hadScheme) {
    parsed.port = DEFAULT_BACKEND_PORT;
  }

  // A path is kept (a hub behind a reverse proxy may live under one) but the
  // trailing slash goes: the client appends paths that start with `/`, and
  // `.../` plus `/api/...` would produce a double slash the backend's router
  // does not match.
  const path = parsed.pathname.replace(/\/+$/, '');
  const value = `${parsed.origin}${path}`;

  return { value, error: null, adjusted: value !== trimmed };
}

export async function saveServerAddress(address: string): Promise<void> {
  if (isWeb) {
    webStorage()?.setItem(ADDRESS_KEY, address);
    return;
  }
  await SecureStore.setItemAsync(ADDRESS_KEY, address);
}

export async function loadServerAddress(): Promise<string | null> {
  if (isWeb) {
    return webStorage()?.getItem(ADDRESS_KEY) ?? null;
  }
  try {
    return await SecureStore.getItemAsync(ADDRESS_KEY);
  } catch {
    // An unreadable entry must not block startup: the build-time default is
    // used instead, and the user can re-enter the address.
    return null;
  }
}

export async function clearServerAddress(): Promise<void> {
  if (isWeb) {
    webStorage()?.removeItem(ADDRESS_KEY);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(ADDRESS_KEY);
  } catch {
    // Already absent; nothing to do.
  }
}
