import { getTodayLocalDateString, type JournalEntry } from '../types/journal';

export interface DayRhythmCell {
  date: string;
  count: number;
  avgScore: number;
  entries: JournalEntry[];
}

export interface ConsistencyStats {
  currentStreak: number;
  longestStreak: number;
  totalEntries: number;
  totalMinutes: number;
  activeDaysLast30: number;
  activeDaysThisWeek: number;
  averageScore: number;
  uniquePlacesCount: number;
  rhythmDays: DayRhythmCell[]; // last 84 days (12 weeks)
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeConsistencyStats(entries: JournalEntry[]): ConsistencyStats {
  const activeEntries = entries.filter((e) => !e.isArchived);
  const byDate = new Map<string, JournalEntry[]>();

  let totalSec = 0;
  let scoreSum = 0;
  const placeSet = new Set<string>();

  for (const entry of activeEntries) {
    const existing = byDate.get(entry.recordedDate) || [];
    existing.push(entry);
    byDate.set(entry.recordedDate, existing);

    const effectiveDur =
      entry.editConfig.trimEnd > entry.editConfig.trimStart
        ? entry.editConfig.trimEnd - entry.editConfig.trimStart
        : entry.durationSec;
    totalSec += Math.max(0, effectiveDur);
    scoreSum += entry.consistencyScore;
    if (entry.placeName.trim()) {
      placeSet.add(entry.placeName.trim().toLowerCase());
    }
  }

  const today = getTodayLocalDateString();

  // Current streak: counts consecutive days ending today or yesterday
  let currentStreak = 0;
  let cursor = byDate.has(today) ? today : addDays(today, -1);
  while (byDate.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // Longest streak across all recorded dates
  const sortedDates = Array.from(byDate.keys()).sort();
  let longestStreak = 0;
  let running = 0;
  for (let i = 0; i < sortedDates.length; i++) {
    if (i === 0) {
      running = 1;
    } else if (addDays(sortedDates[i - 1], 1) === sortedDates[i]) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
  }

  // Last 84 days rhythm grid (12 weeks)
  const rhythmDays: DayRhythmCell[] = [];
  let activeDaysLast30 = 0;
  let activeDaysThisWeek = 0;

  for (let offset = 83; offset >= 0; offset--) {
    const dStr = addDays(today, -offset);
    const list = byDate.get(dStr) || [];
    const avgScore =
      list.length > 0
        ? Number((list.reduce((acc, item) => acc + item.consistencyScore, 0) / list.length).toFixed(1))
        : 0;
    rhythmDays.push({
      date: dStr,
      count: list.length,
      avgScore,
      entries: list,
    });
    if (offset < 30 && list.length > 0) activeDaysLast30 += 1;
    if (offset < 7 && list.length > 0) activeDaysThisWeek += 1;
  }

  return {
    currentStreak,
    longestStreak,
    totalEntries: activeEntries.length,
    totalMinutes: Math.round(totalSec / 60),
    activeDaysLast30,
    activeDaysThisWeek,
    averageScore: activeEntries.length > 0 ? Number((scoreSum / activeEntries.length).toFixed(1)) : 0,
    uniquePlacesCount: placeSet.size,
    rhythmDays,
  };
}
