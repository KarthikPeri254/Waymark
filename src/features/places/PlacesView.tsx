import React, { useMemo, useState } from 'react';
import { LocateFixed, MapPin, Play, Plus, Trash2, X } from 'lucide-react';
import {
  createJourneyPlace,
  deleteJourneyPlace,
} from '../../services/journalService';
import {
  formatEditorialDate,
  formatTimecode,
  getTodayLocalDateString,
  SCHEMA_LIMITS,
  type JournalEntry,
  type JourneyPlace,
} from '../../types/journal';

interface PlacesViewProps {
  uid: string;
  entries: JournalEntry[];
  places: JourneyPlace[];
  onOpenEntry: (entry: JournalEntry) => void;
}

interface PlaceSummary {
  key: string;
  name: string;
  region: string;
  notes: string;
  firstVisitedDate: string;
  latitude?: number;
  longitude?: number;
  savedPlaceId?: string;
  entries: JournalEntry[];
}

export function PlacesView({ uid, entries, places, onOpenEntry }: PlacesViewProps) {
  const [selectedPlaceKey, setSelectedPlaceKey] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add place form state
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const [firstVisitedDate, setFirstVisitedDate] = useState(getTodayLocalDateString());
  const [notes, setNotes] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Merge saved JourneyPlaces and unique places tagged on JournalEntries
  const combinedPlaces = useMemo<PlaceSummary[]>(() => {
    const map = new Map<string, PlaceSummary>();

    for (const p of places) {
      const key = p.name.trim().toLowerCase();
      map.set(key, {
        key,
        name: p.name,
        region: p.region,
        notes: p.notes,
        firstVisitedDate: p.firstVisitedDate,
        latitude: p.latitude,
        longitude: p.longitude,
        savedPlaceId: p.id,
        entries: [],
      });
    }

    for (const entry of entries.filter((e) => !e.isArchived)) {
      const cleanName = entry.placeName.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.entries.push(entry);
        if (!existing.region && entry.placeRegion) {
          existing.region = entry.placeRegion;
        }
        if (entry.recordedDate < existing.firstVisitedDate) {
          existing.firstVisitedDate = entry.recordedDate;
        }
      } else {
        map.set(key, {
          key,
          name: cleanName,
          region: entry.placeRegion,
          notes: '',
          firstVisitedDate: entry.recordedDate,
          latitude: entry.latitude,
          longitude: entry.longitude,
          entries: [entry],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.entries.length !== a.entries.length) return b.entries.length - a.entries.length;
      return b.firstVisitedDate.localeCompare(a.firstVisitedDate);
    });
  }, [entries, places]);

  const activePlace = useMemo(() => {
    if (!selectedPlaceKey) return combinedPlaces[0] || null;
    return combinedPlaces.find((p) => p.key === selectedPlaceKey) || combinedPlaces[0] || null;
  }, [combinedPlaces, selectedPlaceKey]);

  const captureGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setLocating(false);
      },
      () => {
        setError('Location access was denied. You can still log the place name manually.');
        setLocating(false);
      },
      { timeout: 8000 }
    );
  };

  const handleAddPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a place name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createJourneyPlace(uid, {
        name: name.trim(),
        region: region.trim(),
        notes: notes.trim(),
        firstVisitedDate,
        latitude: coords?.lat,
        longitude: coords?.lng,
      });
      setSelectedPlaceKey(name.trim().toLowerCase());
      setName('');
      setRegion('');
      setNotes('');
      setCoords(null);
      setShowAddForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save place.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSavedPlace = async (placeId: string) => {
    try {
      await deleteJourneyPlace(uid, placeId);
      setSelectedPlaceKey(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove place.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs text-[#5E5E5A]">Journey geography · Personal trail</p>
          <h1 className="text-3xl sm:text-4xl font-normal tracking-tight text-[#141413]">
            Places Along Your Way
          </h1>
          <p className="text-sm sm:text-base text-[#5E5E5A] leading-relaxed">
            Every city, trail, and quiet room where you recorded a video journal is gathered here
            so you can revisit each chapter of your life by location.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#141413] text-white text-sm font-medium hover:bg-[#2B2B29] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
        >
          {showAddForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showAddForm ? 'Close Form' : 'Log a Place'}
        </button>
      </div>

      {/* Optional Add Place Form */}
      {showAddForm && (
        <form
          onSubmit={(e) => void handleAddPlace(e)}
          className="bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-medium text-[#141413]">Add a Journey Stop</h2>
            <button
              type="button"
              onClick={captureGps}
              disabled={locating}
              className="inline-flex items-center gap-1.5 text-xs text-[#5E5E5A] hover:text-[#141413] cursor-pointer"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {locating
                ? 'Reading GPS...'
                : coords
                  ? `GPS ${coords.lat.toFixed(2)}, ${coords.lng.toFixed(2)}`
                  : 'Attach Current GPS'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="place-name" className="block text-xs font-medium text-[#141413]">
                Place name
              </label>
              <input
                id="place-name"
                type="text"
                maxLength={SCHEMA_LIMITS.PLACE_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Kyoto, Rishikesh, Home Studio"
                className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="place-region" className="block text-xs font-medium text-[#141413]">
                Region / Country
              </label>
              <input
                id="place-region"
                type="text"
                maxLength={SCHEMA_LIMITS.PLACE_REGION_MAX}
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="e.g., Japan"
                className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="place-date" className="block text-xs font-medium text-[#141413]">
                First visited
              </label>
              <input
                id="place-date"
                type="date"
                value={firstVisitedDate}
                onChange={(e) => setFirstVisitedDate(e.target.value)}
                className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm font-mono text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="place-notes" className="block text-xs font-medium text-[#141413]">
              What this place means in your journey
            </label>
            <textarea
              id="place-notes"
              rows={2}
              maxLength={SCHEMA_LIMITS.PLACE_NOTES_MAX}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Reflections on this season or trip..."
              className="w-full rounded-xl border border-[#E6E6E2] bg-[#F9F9F8] px-3.5 py-2.5 text-sm text-[#141413] focus:outline-none focus:border-[#141413] focus:bg-white resize-none"
            />
          </div>

          {error && <p className="text-xs text-[#D9381E]">{error}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#D9381E] text-white text-sm font-semibold hover:bg-[#BF2F18] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Place'}
            </button>
          </div>
        </form>
      )}

      {/* Places Directory + Trail Detail Split */}
      {combinedPlaces.length === 0 ? (
        <div className="bg-white border border-[#E6E6E2] rounded-2xl p-10 text-center space-y-2">
          <MapPin className="w-6 h-6 mx-auto text-[#5E5E5A]" />
          <p className="font-editorial text-xl text-[#141413]">No places documented yet</p>
          <p className="text-sm text-[#5E5E5A] max-w-md mx-auto">
            Add a place name whenever you upload a video journal, or click “Log a Place” above to
            record a destination along your journey.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Place List */}
          <div className="lg:col-span-5 bg-white border border-[#E6E6E2] rounded-2xl divide-y divide-[#E6E6E2] overflow-hidden">
            {combinedPlaces.map((place) => {
              const isSelected = activePlace?.key === place.key;
              return (
                <button
                  key={place.key}
                  type="button"
                  onClick={() => setSelectedPlaceKey(place.key)}
                  className={`w-full px-5 py-4 text-left flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#141413] text-white' : 'hover:bg-[#F9F9F8] text-[#141413]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{place.name}</p>
                    <p
                      className={`text-xs truncate mt-0.5 ${
                        isSelected ? 'text-white/70' : 'text-[#5E5E5A]'
                      }`}
                    >
                      {place.region ? `${place.region} · ` : ''}
                      Since {formatEditorialDate(place.firstVisitedDate)}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      isSelected ? 'text-white/80' : 'text-[#5E5E5A]'
                    }`}
                  >
                    {place.entries.length}{' '}
                    {place.entries.length === 1 ? 'clip' : 'clips'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Selected Place Journal Trail */}
          {activePlace && (
            <div className="lg:col-span-7 bg-white border border-[#E6E6E2] rounded-2xl p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#E6E6E2]">
                <div className="space-y-1">
                  <p className="text-xs text-[#5E5E5A]">
                    {activePlace.region || 'Logged location'}
                    {typeof activePlace.latitude === 'number' &&
                    typeof activePlace.longitude === 'number'
                      ? ` · ${activePlace.latitude.toFixed(3)}, ${activePlace.longitude.toFixed(3)}`
                      : ''}
                  </p>
                  <h2 className="text-2xl font-normal text-[#141413]">{activePlace.name}</h2>
                  {activePlace.notes && (
                    <p className="text-sm text-[#5E5E5A] leading-relaxed pt-1">
                      {activePlace.notes}
                    </p>
                  )}
                </div>

                {activePlace.savedPlaceId && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteSavedPlace(activePlace.savedPlaceId!)}
                    aria-label={`Remove saved place ${activePlace.name}`}
                    className="p-2 rounded-lg text-[#5E5E5A] hover:text-[#D9381E] hover:bg-[#F9F9F8] transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {activePlace.entries.length === 0 ? (
                <p className="text-sm text-[#5E5E5A]">
                  No video clips are tagged with “{activePlace.name}” yet. Choose this place the
                  next time you upload a journal entry.
                </p>
              ) : (
                <div className="space-y-4">
                  <p className="text-xs text-[#5E5E5A]">
                    Chronological recordings at {activePlace.name}
                  </p>
                  <div className="divide-y divide-[#E6E6E2]">
                    {activePlace.entries.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => onOpenEntry(entry)}
                        className="w-full py-4 first:pt-0 last:pb-0 flex items-center gap-4 text-left group cursor-pointer"
                      >
                        <div className="w-28 aspect-video rounded-xl overflow-hidden bg-[#141413] shrink-0 relative border border-[#E6E6E2]">
                          {entry.thumbnailDataUrl ? (
                            <img
                              src={entry.thumbnailDataUrl}
                              alt={entry.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/60">
                              <Play className="w-4 h-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-medium text-[#141413] group-hover:text-[#D9381E] transition-colors truncate">
                            {entry.title}
                          </p>
                          <p className="text-xs text-[#5E5E5A] font-mono tabular-nums">
                            {formatEditorialDate(entry.recordedDate)} ·{' '}
                            {formatTimecode(entry.durationSec)} · Consistency{' '}
                            {entry.consistencyScore}/5
                          </p>
                          {entry.reflection && (
                            <p className="text-xs text-[#5E5E5A] line-clamp-1">
                              {entry.reflection}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
