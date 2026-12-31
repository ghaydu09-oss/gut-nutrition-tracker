import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Clock, Pencil, Trash2 } from 'lucide-react';
import { db } from '../db/database';
import type { BowelLog, BristolType } from '../db/types';
import {
  formatDateTimeShort,
  formatRelativeDuration,
  fromDateTimeLocalValue,
  getLocalDateStr,
  timestampForDateStr,
  toDateTimeLocalValue,
} from '../utils/dateUtils';
import {
  BRISTOL_SCALE,
  BristolSvg,
  getBristolInfo,
  SYMPTOM_TAGS,
} from './BristolIcons';
import { SymptomChecker } from './SymptomChecker';

interface GutLogTabProps {
  selectedDateStr: string;
  onNotify: (msg: string) => void;
}

export function GutLogTab({ selectedDateStr, onNotify }: GutLogTabProps) {
  const [view, setView] = useState<'log' | 'checker'>('log');
  const defaultTs = () => {
    const now = new Date();
    return selectedDateStr === getLocalDateStr()
      ? Date.now()
      : timestampForDateStr(selectedDateStr, now.getHours(), now.getMinutes());
  };

  const [bristolType, setBristolType] = useState<BristolType>(4);
  const [tags, setTags] = useState<string[]>([]);
  const [timestamp, setTimestamp] = useState<number>(defaultTs);
  const [notes, setNotes] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);

  const history =
    useLiveQuery(
      () => db.bowelLogs.orderBy('timestamp').reverse().limit(30).toArray(),
      [],
    ) ?? [];

  const lastBm = history[0];
  const selectedInfo = getBristolInfo(bristolType);

  const toggleTag = (tag: string) => {
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const resetForm = () => {
    setEditingId(null);
    setBristolType(4);
    setTags([]);
    setNotes('');
    setTimestamp(Date.now());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const record: BowelLog = {
      ...(editingId ? { id: editingId } : {}),
      bristolType,
      tags,
      timestamp,
      dateStr: getLocalDateStr(timestamp),
      notes: notes.trim() || undefined,
    };

    if (editingId) {
      await db.bowelLogs.put(record);
      onNotify(`Updated Bristol Type ${bristolType} log`);
    } else {
      await db.bowelLogs.add(record);
      onNotify(`Logged Bristol Type ${bristolType}`);
    }
    resetForm();
  };

  const startEdit = (log: BowelLog) => {
    setEditingId(log.id ?? null);
    setBristolType(log.bristolType);
    setTags(log.tags);
    setTimestamp(log.timestamp);
    setNotes(log.notes ?? '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4">
      {/* Segmented Control */}
      <div className="grid grid-cols-2 bg-slate-200/70 rounded-xl p-1 gap-1">
        <button
          type="button"
          onClick={() => setView('log')}
          className={`py-2 rounded-lg text-xs font-bold transition-colors ${
            view === 'log'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Log BM
        </button>
        <button
          type="button"
          onClick={() => setView('checker')}
          className={`py-2 rounded-lg text-xs font-bold transition-colors ${
            view === 'checker'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Symptoms &amp; Tips
        </button>
      </div>

      {view === 'checker' ? (
        <SymptomChecker />
      ) : (
        <>
          {/* Time since last BM banner */}
      <div className="bg-teal-700 text-white rounded-2xl p-4 shadow-sm flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-100">
            Time Since Last BM
          </p>
          <p className="text-2xl font-extrabold mt-0.5">
            {lastBm ? formatRelativeDuration(lastBm.timestamp) : 'No logs yet'}
          </p>
          {lastBm && (
            <p className="text-xs text-teal-100 mt-0.5">
              Last: Type {lastBm.bristolType} ({getBristolInfo(lastBm.bristolType).categoryLabel}) ·{' '}
              {formatDateTimeShort(lastBm.timestamp)}
            </p>
          )}
        </div>
        <span className="p-3 rounded-2xl bg-white/15">
          <Clock className="w-6 h-6" />
        </span>
      </div>

      {/* Quick-Log Card (< 5 seconds) */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Edit Bowel Movement' : 'Quick Bowel Log'}
            </h2>
            <p className="text-xs text-slate-500">Tap a Bristol type below &amp; hit Log</p>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg bg-slate-100"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {/* Bristol Scale Legend */}
        <div className="flex gap-2 text-[11px] font-semibold">
          <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700">
            1–2: Constipated
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
            3–4: Ideal
          </span>
          <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">
            5–7: Loose
          </span>
        </div>

        {/* Visual Bristol 1-7 Grid */}
        <div className="grid grid-cols-2 gap-2">
          {BRISTOL_SCALE.map((b) => {
            const active = bristolType === b.type;
            return (
              <button
                key={b.type}
                type="button"
                onClick={() => setBristolType(b.type)}
                className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                  active
                    ? b.borderActive
                    : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50'
                }`}
              >
                <BristolSvg type={b.type} className="w-11 h-7 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-slate-900">
                    Type {b.type}{' '}
                    <span className={`font-semibold ${b.badgeText}`}>
                      · {b.categoryLabel}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 leading-tight truncate">
                    {b.shortDesc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Symptom Chips */}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-2">
            Symptoms / Feel (optional)
          </label>
          <div className="flex flex-wrap gap-2">
            {SYMPTOM_TAGS.map((tag) => {
              const active = tags.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`px-3 py-2 rounded-full text-xs font-semibold border transition-colors ${
                    active
                      ? tag === 'Easy / Complete'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>

        {/* Timestamp & Notes */}
        <div className="grid grid-cols-1 gap-2.5">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={toDateTimeLocalValue(timestamp)}
              onChange={(e) => setTimestamp(fromDateTimeLocalValue(e.target.value))}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any triggers, color, or relief notes..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white text-sm font-bold shadow-sm transition-colors"
        >
          <CheckCircle2 className="w-5 h-5" />
          {editingId
            ? `Save Changes (Type ${bristolType})`
            : `Log Type ${bristolType} · ${selectedInfo.categoryLabel}`}
        </button>
      </form>

      {/* Recent History */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100">
          <h3 className="text-sm font-bold text-slate-900">
            Recent History ({history.length})
          </h3>
        </div>
        {history.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">
            No bowel movements logged yet.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {history.map((log) => {
              const info = getBristolInfo(log.bristolType);
              return (
                <li key={log.id} className="p-3.5 flex items-start gap-3">
                  <span
                    className={`w-11 h-10 rounded-xl flex items-center justify-center shrink-0 ${info.badgeBg}`}
                  >
                    <BristolSvg type={log.bristolType} className="w-9 h-6" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full ${info.badgeBg} ${info.badgeText}`}
                      >
                        Type {log.bristolType} · {info.categoryLabel}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {formatDateTimeShort(log.timestamp)}
                      </span>
                    </div>
                    {log.tags.length > 0 && (
                      <p className="text-xs text-slate-600 mt-1">
                        {log.tags.join(' · ')}
                      </p>
                    )}
                    {log.notes && (
                      <p className="text-xs text-slate-500 italic mt-0.5">
                        &ldquo;{log.notes}&rdquo;
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(log)}
                      className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                      aria-label="Edit log"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (log.id) {
                          void db.bowelLogs.delete(log.id);
                          onNotify('Bowel log deleted');
                        }
                      }}
                      className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      aria-label="Delete log"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
        </>
      )}
    </div>
  );
}
