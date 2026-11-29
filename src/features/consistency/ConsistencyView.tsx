import React, { useMemo, useState } from 'react';
import { Check, Play } from 'lucide-react';
import { computeConsistencyStats } from '../../utils/consistency';
import { updateUserProfileSettings } from '../../services/journalService';
import {
  formatEditorialDate,
  formatTimecode,
  MOOD_LABELS,
  SCHEMA_LIMITS,
  type JournalEntry,
  type UserProfile,
} from '../../types/journal';

interface ConsistencyViewProps {
  uid: string;
  profile: UserProfile | null;
  entries: JournalEntry[];
  onOpenEntry: (entry: JournalEntry) => void;
}

export function ConsistencyView({
  uid,
  profile,
  entries,
  onOpenEntry,
}: ConsistencyViewProps) {
  const stats = useMemo(() => computeConsistencyStats(entries), [entries]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const [goalText, setGoalText] = useState(
    profile?.dailyGoalLabel || 'Speak honestly for 2 minutes each day about progress and consistency.'
  );
  const [weeklyTarget, setWeeklyTarget] = useState(profile?.weeklyTargetDays || 5);
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalSaved, setGoalSaved] = useState(false);

  const selectedDay = useMemo(() => {
    if (!selectedDate) return null;
    return stats.rhythmDays.find((d) => d.date === selectedDate) || null;
  }, [selectedDate, stats.rhythmDays]);

  const weeklyProgressPct = Math.min(
    100,
    Math.round((stats.activeDaysThisWeek / Math.max(1, weeklyTarget)) * 100)
  );

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGoal(true);
    setGoalSaved(false);
    try {
      await updateUserProfileSettings(uid, {
        dailyGoalLabel: goalText,
        weeklyTargetDays: weeklyTarget,
      });
      setGoalSaved(true);
      window.setTimeout(() => setGoalSaved(false), 2500);
    } finally {
      setSavingGoal(false);
    }
  };

  const recentEntries = useMemo(
    () => entries.filter((e) => !e.isArchived).slice(0, 10),
    [entries]
  );

  return (
    <div className="space-y-10">
      {/* Header */}
      <div className="max-w-2xl space-y-2">
        <p className="text-xs text-[#5E5E5A]">Personal rhythm · 84-day ledger</p>
        <h1 className="text-3xl sm:text-4xl font-normal tracking-tight text-[#141413]">
          Consistency & Progress
        </h1>
        <p className="text-sm sm:text-base text-[#5E5E5A] leading-relaxed">
          Track how steadily you are showing up for yourself. Every recorded video counts toward
          your streak and builds an honest record you can watch back anytime.
        </p>
      </div>

      {/* 4-Column Tabular Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        <div className="bg-white border border-[#E6E6E2] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#5E5E5A]">Current Streak</p>
          <p className="font-mono text-3xl font-medium text-[#141413] tabular-nums">
            {stats.currentStreak}
            <span className="text-sm font-sans font-normal text-[#5E5E5A] ml-1.5">days</span>
          </p>
        </div>

        <div className="bg-white border border-[#E6E6E2] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#5E5E5A]">Longest Streak</p>
          <p className="font-mono text-3xl font-medium text-[#141413] tabular-nums">
            {stats.longestStreak}
            <span className="text-sm font-sans font-normal text-[#5E5E5A] ml-1.5">days</span>
          </p>
        </div>

        <div className="bg-white border border-[#E6E6E2] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#5E5E5A]">Active Days (30d)</p>
          <p className="font-mono text-3xl font-medium text-[#141413] tabular-nums">
            {stats.activeDaysLast30}
            <span className="text-sm font-sans font-normal text-[#5E5E5A] ml-1.5">/ 30</span>
          </p>
        </div>

        <div className="bg-white border border-[#E6E6E2] rounded-2xl p-5 space-y-1.5">
          <p className="text-xs text-[#5E5E5A]">Avg Consistency Score</p>
          <p className="font-mono text-3xl font-medium text-[#141413] tabular-nums">
            {stats.averageScore > 0 ? stats.averageScore.toFixed(1) : '—'}
            <span className="text-sm font-sans font-normal text-[#5E5E5A] ml-1.5">/ 5.0</span>
          </p>
        </div>
      </div>

      {/* 84-Day Rhythm Matrix + Commitment Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <section className="lg:col-span-8 bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-medium text-[#141413]">12-Week Journal Rhythm</h2>
              <p className="text-xs text-[#5E5E5A] mt-0.5">
                Select any day to inspect entries recorded on that date
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#5E5E5A]">
              <span>Quiet</span>
              <span className="w-3 h-3 rounded-[3px] bg-[#EFEFEC] border border-[#E2E2DC]" />
              <span className="w-3 h-3 rounded-[3px] bg-[#F2B5A7]" />
              <span className="w-3 h-3 rounded-[3px] bg-[#E36E58]" />
              <span className="w-3 h-3 rounded-[3px] bg-[#D9381E]" />
              <span>Strong</span>
            </div>
          </div>

          <div className="grid grid-cols-12 sm:grid-cols-14 gap-1.5">
            {stats.rhythmDays.map((cell) => {
              let tone = 'bg-[#EFEFEC] border-[#E6E6E2] hover:border-[#141413]';
              if (cell.count > 0) {
                if (cell.avgScore >= 4.5) {
                  tone = 'bg-[#D9381E] border-[#C22F17]';
                } else if (cell.avgScore >= 3.2) {
                  tone = 'bg-[#E36E58] border-[#D95C45]';
                } else {
                  tone = 'bg-[#F2B5A7] border-[#E69E8E]';
                }
              }
              const isSelected = selectedDate === cell.date;
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => setSelectedDate(isSelected ? null : cell.date)}
                  title={`${formatEditorialDate(cell.date)} — ${cell.count} ${
                    cell.count === 1 ? 'entry' : 'entries'
                  }`}
                  className={`aspect-square rounded-[4px] border transition-transform cursor-pointer ${tone} ${
                    isSelected ? 'ring-2 ring-[#141413] ring-offset-1 scale-105' : ''
                  }`}
                />
              );
            })}
          </div>

          {/* Weekly Target Bar */}
          <div className="pt-4 border-t border-[#E6E6E2] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#5E5E5A]">Last 7 days progress</span>
              <span className="font-mono tabular-nums text-[#141413] font-medium">
                {stats.activeDaysThisWeek} of {weeklyTarget} target days ({weeklyProgressPct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#EFEFEC] overflow-hidden">
              <div
                className="h-full bg-[#141413] rounded-full transition-all duration-300"
                style={{ width: `${weeklyProgressPct}%` }}
              />
            </div>
          </div>

          {/* Inspected Day Details */}
          {selectedDay && (
            <div className="pt-4 border-t border-[#E6E6E2] space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-[#141413]">
                  {formatEditorialDate(selectedDay.date)}
                </p>
                <span className="text-xs text-[#5E5E5A] font-mono tabular-nums">
                  {selectedDay.count} {selectedDay.count === 1 ? 'entry' : 'entries'}
                </span>
              </div>
              {selectedDay.entries.length === 0 ? (
                <p className="text-xs text-[#5E5E5A]">No video journal recorded on this day.</p>
              ) : (
                <div className="divide-y divide-[#E6E6E2]">
                  {selectedDay.entries.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onOpenEntry(entry)}
                      className="w-full py-3 flex items-center justify-between gap-4 text-left hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#141413] truncate">{entry.title}</p>
                        <p className="text-xs text-[#5E5E5A] truncate">
                          {MOOD_LABELS[entry.mood]} · Consistency {entry.consistencyScore}/5
                          {entry.placeName ? ` · ${entry.placeName}` : ''}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#141413] shrink-0">
                        <Play className="w-3.5 h-3.5" />
                        {formatTimecode(entry.durationSec)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Personal Commitment Settings */}
        <form
          onSubmit={(e) => void handleSaveGoal(e)}
          className="lg:col-span-4 bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="text-xl font-medium text-[#141413]">Your Commitment</h2>
            <p className="text-xs text-[#5E5E5A]">
              Define the personal cadence you want to hold yourself to.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="goal-statement" className="block text-xs font-medium text-[#141413]">
              Personal intention
            </label>
            <textarea
              id="goal-statement"
              rows={3}
              maxLength={SCHEMA_LIMITS.DAILY_GOAL_MAX}
              value={goalText}
              onChange={(e) => setGoalText(e.target.value)}
              className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white resize-none"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#141413]">
              Weekly target days ({weeklyTarget} / 7)
            </label>
            <div className="grid grid-cols-7 gap-1">
              {[1, 2, 3, 4, 5, 6, 7].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setWeeklyTarget(num)}
                  className={`py-2 rounded-lg font-mono text-xs font-medium transition-colors cursor-pointer ${
                    weeklyTarget === num
                      ? 'bg-[#141413] text-white'
                      : 'bg-[#F1F1EE] text-[#5E5E5A] hover:text-[#141413]'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={savingGoal}
            className="w-full py-2.5 rounded-xl bg-[#141413] text-white text-sm font-medium hover:bg-[#2B2B29] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {goalSaved && <Check className="w-4 h-4" />}
            {savingGoal ? 'Saving...' : goalSaved ? 'Saved' : 'Update Commitment'}
          </button>
        </form>
      </div>

      {/* Consistency Reflection Log */}
      <section className="space-y-4">
        <h2 className="text-2xl font-normal text-[#141413]">Recent Consistency Check-Ins</h2>
        {recentEntries.length === 0 ? (
          <div className="bg-white border border-[#E6E6E2] rounded-2xl p-8 text-center text-sm text-[#5E5E5A]">
            Upload your first video journal entry to start building your consistency timeline.
          </div>
        ) : (
          <div className="bg-white border border-[#E6E6E2] rounded-2xl divide-y divide-[#E6E6E2]">
            {recentEntries.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpenEntry(entry)}
                className="w-full px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-[#F9F9F8] transition-colors cursor-pointer"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-medium text-[#141413] truncate">{entry.title}</p>
                  <p className="text-xs text-[#5E5E5A]">
                    {formatEditorialDate(entry.recordedDate)} · {MOOD_LABELS[entry.mood]}
                    {entry.placeName ? ` · ${entry.placeName}` : ''}
                  </p>
                  {entry.reflection && (
                    <p className="text-xs text-[#5E5E5A] line-clamp-1 pt-0.5">
                      {entry.reflection}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-4 shrink-0 font-mono text-xs tabular-nums">
                  <span className="text-[#141413] font-medium">
                    Score {entry.consistencyScore}/5
                  </span>
                  <span className="text-[#5E5E5A]">{formatTimecode(entry.durationSec)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
