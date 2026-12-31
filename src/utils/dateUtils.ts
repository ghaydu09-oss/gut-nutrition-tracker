/**
 * Local calendar date utilities (always local timezone, never UTC slice).
 */
export function getLocalDateStr(input: Date | number = new Date()): string {
  const d = typeof input === 'number' ? new Date(input) : input;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseLocalDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const d = parseLocalDateStr(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return getLocalDateStr(d);
}

export function formatDisplayDate(dateStr: string): string {
  const today = getLocalDateStr();
  if (dateStr === today) return 'Today';
  if (dateStr === shiftDateStr(today, -1)) return 'Yesterday';
  if (dateStr === shiftDateStr(today, 1)) return 'Tomorrow';
  const d = parseLocalDateStr(dateStr);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatShortDate(dateStr: string): string {
  const d = parseLocalDateStr(dateStr);
  return d.toLocaleDateString(undefined, {
    month: 'numeric',
    day: 'numeric',
  });
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateTimeShort(timestamp: number): string {
  const d = new Date(timestamp);
  const dateStr = getLocalDateStr(d);
  const today = getLocalDateStr();
  const time = formatTime(timestamp);
  if (dateStr === today) return `Today, ${time}`;
  if (dateStr === shiftDateStr(today, -1)) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}, ${time}`;
}

export function formatRelativeDuration(fromTs: number, nowTs = Date.now()): string {
  const diffMs = Math.max(0, nowTs - fromTs);
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return 'Just now';
  if (totalMinutes < 60) return `${totalMinutes}m ago`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 48) {
    return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h ago` : `${days}d ago`;
}

export function toDateTimeLocalValue(timestamp: number): string {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${mins}`;
}

export function fromDateTimeLocalValue(value: string): number {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? Date.now() : parsed.getTime();
}

export function timestampForDateStr(dateStr: string, hour = 12, minute = 0): number {
  const d = parseLocalDateStr(dateStr);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

export function getDateRangeStrings(
  days: number,
  endDateStr: string = getLocalDateStr(),
): string[] {
  const list: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    list.push(shiftDateStr(endDateStr, -i));
  }
  return list;
}

export function getDatesBetween(startDateStr: string, endDateStr: string): string[] {
  if (startDateStr > endDateStr) return [];
  const result: string[] = [];
  let cursor = startDateStr;
  let guard = 0;
  while (cursor <= endDateStr && guard < 400) {
    result.push(cursor);
    cursor = shiftDateStr(cursor, 1);
    guard++;
  }
  return result;
}
