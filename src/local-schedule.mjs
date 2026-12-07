const hour = 3600000;
const day = 24 * hour;
const timeLabel = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const zoneLabel = /^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z][A-Za-z0-9_+-]*)+)$/;

function formatter(timeZone) {
  return new Intl.DateTimeFormat('en', {
    timeZone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    minute: '2-digit', second: '2-digit'
  });
}

export function validScheduleZone(value) {
  if (typeof value !== 'string' || value.length > 100 || !zoneLabel.test(value)) return false;
  try { formatter(value); return true; } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export const validScheduleTime = value => typeof value === 'string' && value.length === 5 && timeLabel.test(value);

function wallClock(format, instant) {
  const p = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, Number(part.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// Treat local date arithmetic as UTC calendar arithmetic, then resolve the
// resulting wall clock label with the runtime's zone database. Only candidates
// that round-trip are accepted; a skipped time never silently moves.
export function localDeadline(at, schedule) {
  const format = formatter(schedule.timeZone);
  const local = new Date(wallClock(format, at));
  const [hours, minutes] = schedule.time.split(':').map(Number);
  local.setUTCHours(hours, minutes, 0, 0);
  const target = local.getTime() + schedule.days * day;
  const offsets = new Set();
  // Sample the surrounding offset regimes rather than assuming all changes
  // are exactly one hour or rounded to a whole UTC hour.
  for (let probe = target - 36 * hour; probe <= target + 36 * hour; probe += hour) {
    offsets.add(wallClock(format, probe) - probe);
  }
  const matches = [...offsets].map(offset => target - offset)
    .filter(candidate => wallClock(format, candidate) === target)
    .sort((a, b) => a - b);
  if (!matches.length) return { error: 'The configured deadline falls in a local time that does not exist. Ask an app administrator to check the schedule.' };
  if (matches.length > 1 && !['earlier', 'later'].includes(schedule.repeatedTime)) {
    return { error: 'The configured deadline falls in a repeated local time. Ask an app administrator to choose which occurrence to use.' };
  }
  return { dueAt: schedule.repeatedTime === 'later' ? matches.at(-1) : matches[0] };
}
