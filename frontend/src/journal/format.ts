/**
 * Timestamp formatting shared by the journal list and the event detail.
 *
 * The backend stores UTC. These helpers render in the DEVICE's timezone,
 * which is what an operator needs ("was that at 3am?"), while the absolute
 * UTC value stays available on the detail screen so a reading can be matched
 * against a server log.
 */

/** Short form for a list row: "15 Jun, 14:03:22". */
export function formatTimestamp(value: string | null): string {
  if (!value) {
    return 'Unknown time';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/** Full form for the detail screen, including the year and the weekday. */
export function formatTimestampLong(value: string | null): string {
  if (!value) {
    return 'Unknown time';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString(undefined, {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

/**
 * "4 minutes ago". Shown next to the absolute time, never instead of it.
 *
 * A relative time alone would be useless in a thesis screenshot and
 * ambiguous in an audit trail, so it is only ever an addition.
 */
export function formatRelative(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const seconds = Math.round((Date.now() - parsed.getTime()) / 1000);
  if (seconds < 0) {
    // A timestamp in the future means the device clock and the hub disagree.
    // Saying so is more useful than rendering "in 3 minutes".
    return 'clock ahead of this device';
  }
  if (seconds < 60) {
    return 'just now';
  }
  const units: [number, string][] = [
    [60, 'minute'],
    [60, 'hour'],
    [24, 'day'],
  ];
  let amount = seconds;
  let label = 'second';
  for (const [factor, nextLabel] of units) {
    if (amount < factor) {
      break;
    }
    amount = Math.floor(amount / factor);
    label = nextLabel;
  }
  return `${amount} ${label}${amount === 1 ? '' : 's'} ago`;
}

/**
 * How long a photo has left, looking FORWARD.
 *
 * `formatRelative` deliberately refuses a future instant -- for an event
 * timestamp that means the clocks disagree. A retention deadline is the
 * opposite case: it is supposed to be in the future, and what matters is how
 * much of the window is left.
 *
 * `overdue` is reported separately because it is a real condition, not a
 * rounding artefact. The sweeper has no scheduler yet (open point C7), so a
 * deadline in the past with the photo still present means nothing has run.
 * Rendering that as "deleted" would state a deletion that did not happen, on
 * exactly the promise that makes keeping the photo acceptable.
 */
export function formatRetentionDeadline(
  value: string | null,
): { text: string; overdue: boolean } | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const seconds = Math.round((parsed.getTime() - Date.now()) / 1000);
  if (seconds <= 0) {
    return { text: 'past its deadline and not yet removed', overdue: true };
  }
  if (seconds < 3600) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return { text: `in ${minutes} minute${minutes === 1 ? '' : 's'}`, overdue: false };
  }
  if (seconds < 86_400) {
    const hours = Math.round(seconds / 3600);
    return { text: `in ${hours} hour${hours === 1 ? '' : 's'}`, overdue: false };
  }
  const days = Math.round(seconds / 86_400);
  return { text: `in ${days} day${days === 1 ? '' : 's'}`, overdue: false };
}
