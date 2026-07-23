// Shop-local quiet hours math. All computations step through real Date
// instants and read the local hour via Intl, so DST transitions are handled
// by the timezone database rather than by naive hour arithmetic.

function localParts(date, tz) {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz || "UTC",
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    });
    const parts = fmt.formatToParts(date);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    // Intl may report hour 24 for midnight in some locales; normalize
    return { hour: get("hour") % 24, minute: get("minute") };
  } catch {
    return { hour: date.getUTCHours(), minute: date.getUTCMinutes() };
  }
}

export function hourInTimezone(date, tz) {
  return localParts(date, tz).hour;
}

export function isQuietHour(hour, start, end) {
  if (start === end) return false; // degenerate window = disabled
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end; // overnight window, e.g. 22 → 9
}

/**
 * When should a reminder fire? `now + delayMinutes`, pushed forward to the
 * end of the shop-local quiet window if it lands inside one.
 */
export function computeSendAt(now, delayMinutes, settings, tz) {
  let candidate = new Date(now.getTime() + (delayMinutes || 0) * 60_000);

  if (!settings.quietHoursEnabled) return candidate;
  const start = settings.quietHoursStart;
  const end = settings.quietHoursEnd;

  let { hour, minute } = localParts(candidate, tz);
  if (!isQuietHour(hour, start, end)) return candidate;

  // Snap to the next top-of-hour, then step hour by hour (bounded) until the
  // window ends. Small random jitter so every shop in a timezone doesn't
  // fire at exactly end:00.
  candidate = new Date(candidate.getTime() + (60 - minute) * 60_000);
  for (let i = 0; i < 26; i++) {
    hour = hourInTimezone(candidate, tz);
    if (!isQuietHour(hour, start, end)) break;
    candidate = new Date(candidate.getTime() + 60 * 60_000);
  }
  return new Date(candidate.getTime() + Math.floor(Math.random() * 120_000));
}
