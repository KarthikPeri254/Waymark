import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  CalendarCheck2,
  Film,
  Lock,
  MapPin,
  Play,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';
import { auth, googleProvider } from './services/firebase';
import {
  ensureUserProfile,
  subscribeJournalEntries,
  subscribeJourneyPlaces,
  subscribeUserProfile,
} from './services/journalService';
import { getVaultStatsForOwner } from './services/videoVault';
import { computeConsistencyStats } from './utils/consistency';
import {
  computeCssFilter,
  formatEditorialDate,
  formatTimecode,
  MOOD_LABELS,
  type JournalEntry,
  type JourneyPlace,
  type MoodOption,
  type UserProfile,
} from './types/journal';
import { SignInGate } from './features/auth/SignInGate';
import { UploadCaptureModal } from './features/journal/UploadCaptureModal';
import { VideoEditorStudio } from './features/studio/VideoEditorStudio';
import { ConsistencyView } from './features/consistency/ConsistencyView';
import { PlacesView } from './features/places/PlacesView';
import { PrivacyView } from './features/privacy/PrivacyView';

type NavSection = 'journal' | 'consistency' | 'places' | 'privacy';
type FeedFilter = 'all' | 'archived' | MoodOption;

const EMPTY_HERO_IMAGE = '/src/assets/images/waymark_hero_journal_1795794652418.jpg';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [places, setPlaces] = useState<JourneyPlace[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // Local IndexedDB vault stats
  const [vaultClipCount, setVaultClipCount] = useState(0);
  const [vaultBytes, setVaultBytes] = useState(0);
  const [localClipIds, setLocalClipIds] = useState<Set<string>>(new Set());

  // Navigation & UI overlays
  const [activeSection, setActiveSection] = useState<NavSection>('journal');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [activeEditorEntryId, setActiveEditorEntryId] = useState<string | null>(null);
  const [isCurtainLocked, setIsCurtainLocked] = useState(false);
  const [emptyHeroFailed, setEmptyHeroFailed] = useState(false);

  // Feed filters
  const [searchQuery, setSearchQuery] = useState('');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all');
  const [placeFilter, setPlaceFilter] = useState<string>('all');

  const refreshVaultStats = useCallback(async (uid: string) => {
    try {
      const stats = await getVaultStatsForOwner(uid);
      setVaultClipCount(stats.clipCount);
      setVaultBytes(stats.totalBytes);
      setLocalClipIds(stats.entryIds);
    } catch {
      setVaultClipCount(0);
      setVaultBytes(0);
      setLocalClipIds(new Set());
    }
  }, []);

  // Auth state subscription
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError(null);

      if (!nextUser) {
        setProfile(null);
        setProfileReady(false);
        setEntries([]);
        setPlaces([]);
        setActiveEditorEntryId(null);
        setShowUploadModal(false);
        setIsCurtainLocked(false);
        return;
      }

      setDataLoading(true);
      try {
        const ensured = await ensureUserProfile(nextUser);
        setProfile(ensured);
        setProfileReady(true);
        void refreshVaultStats(nextUser.uid);
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to initialize your private journal profile.'
        );
        setProfileReady(false);
      } finally {
        setDataLoading(false);
      }
    });

    return () => unsubscribe();
  }, [refreshVaultStats]);

  // Firestore real-time listeners (strictly gated on authReady && user && profileReady)
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;

    const unsubProfile = subscribeUserProfile(user.uid, (nextProfile) => {
      if (nextProfile) setProfile(nextProfile);
    });
    const unsubEntries = subscribeJournalEntries(user.uid, (nextEntries) => {
      setEntries(nextEntries);
    });
    const unsubPlaces = subscribeJourneyPlaces(user.uid, (nextPlaces) => {
      setPlaces(nextPlaces);
    });

    return () => {
      unsubProfile();
      unsubEntries();
      unsubPlaces();
    };
  }, [authReady, user, profileReady]);

  // Optional auto-lock privacy curtain when switching browser tabs
  useEffect(() => {
    if (!user || !profile?.vaultLockEnabled) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setIsCurtainLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [user, profile?.vaultLockEnabled]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before finishing.');
      } else {
        setAuthError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const stats = useMemo(() => computeConsistencyStats(entries), [entries]);

  const knownPlaceNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of places) {
      if (p.name.trim()) set.add(p.name.trim());
    }
    for (const e of entries) {
      if (e.placeName.trim()) set.add(e.placeName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [entries, places]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (feedFilter === 'archived') {
        if (!entry.isArchived) return false;
      } else {
        if (entry.isArchived) return false;
        if (feedFilter !== 'all' && entry.mood !== feedFilter) return false;
      }

      if (placeFilter !== 'all') {
        if (entry.placeName.trim().toLowerCase() !== placeFilter.toLowerCase()) return false;
      }

      if (q) {
        const haystack = [
          entry.title,
          entry.reflection,
          entry.placeName,
          entry.placeRegion,
          entry.recordedDate,
          ...entry.tags,
          ...entry.chapters.map((c) => c.label),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [entries, feedFilter, placeFilter, searchQuery]);

  const activeEditorEntry = useMemo(
    () => entries.find((e) => e.id === activeEditorEntryId) || null,
    [entries, activeEditorEntryId]
  );

  // Loading state while checking auth
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F9F9F8] flex items-center justify-center">
        <p className="font-editorial text-lg text-[#5E5E5A]">Opening Waymark...</p>
      </div>
    );
  }

  // Signed-out editorial landing & sign-in gate
  if (!user) {
    return <SignInGate onSignIn={handleSignIn} authError={authError} />;
  }

  // Privacy curtain screen
  if (isCurtainLocked) {
    return (
      <div className="min-h-screen bg-[#0B0B0C] text-white flex flex-col items-center justify-center p-6 text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-white/8 border border-white/15 flex items-center justify-center">
          <Lock className="w-6 h-6 text-white/85" />
        </div>
        <div className="space-y-2 max-w-sm">
          <h1 className="font-editorial text-3xl font-normal tracking-tight">
            Waymark Vault Locked
          </h1>
          <p className="text-sm text-white/60">
            Your private video journal is hidden. Unlock to continue your session as {user.email}.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setIsCurtainLocked(false)}
            className="px-6 py-3 rounded-xl bg-white text-[#141413] text-sm font-semibold hover:bg-white/90 transition-colors cursor-pointer min-h-[44px]"
          >
            Unlock Vault
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="px-5 py-3 rounded-xl border border-white/20 text-sm text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer min-h-[44px]"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: NavSection; label: string; icon: typeof Film }[] = [
    { id: 'journal', label: 'Journal', icon: Film },
    { id: 'consistency', label: 'Consistency', icon: CalendarCheck2 },
    { id: 'places', label: 'Places', icon: MapPin },
    { id: 'privacy', label: 'Privacy', icon: Shield },
  ];

  const firstName = (profile?.displayName || user.displayName || '').split(' ')[0];

  return (
    <div className="min-h-screen bg-[#F9F9F8] text-[#141413] flex flex-col pb-20 md:pb-0">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F9F9F8]/95 backdrop-blur-md border-b border-[#E6E6E2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[52px] md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveSection('journal')}
            className="font-editorial text-xl font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Waymark
          </button>

          {/* Zone 2: 4 concise single-line nav links on desktop */}
          <nav className="hidden md:flex items-center gap-7 text-sm">
            {navItems.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    active
                      ? 'text-[#141413] font-medium border-[#141413]'
                      : 'text-[#5E5E5A] border-transparent hover:text-[#141413]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D9381E] text-white text-xs sm:text-sm font-semibold hover:bg-[#BF2F18] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] md:min-h-[40px]"
            >
              <Plus className="w-4 h-4" />
              <span>Upload Video</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 md:py-12">
        {dataLoading ? (
          <div className="py-24 text-center text-sm text-[#5E5E5A]">
            Loading your private journal...
          </div>
        ) : activeSection === 'journal' ? (
          <div className="space-y-10">
            {/* Editorial Personal Greeting & Quiet Metrics Line */}
            <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#E6E6E2]">
              <div className="space-y-2.5 max-w-2xl">
                <p className="text-xs text-[#5E5E5A] font-mono tabular-nums">
                  {stats.totalEntries} {stats.totalEntries === 1 ? 'video' : 'videos'} ·{' '}
                  {stats.currentStreak}-day streak · {stats.totalMinutes} min spoken ·{' '}
                  {stats.uniquePlacesCount} {stats.uniquePlacesCount === 1 ? 'place' : 'places'}
                </p>
                <h1
                  className="text-3xl sm:text-4xl font-normal tracking-tight text-[#141413]"
                  style={{ textWrap: 'balance' }}
                >
                  {firstName ? `${firstName}’s Video Journal` : 'Your Private Video Journal'}
                </h1>
                {profile?.dailyGoalLabel && (
                  <p className="text-sm sm:text-base text-[#5E5E5A] leading-relaxed">
                    {profile.dailyGoalLabel}
                  </p>
                )}
              </div>

              {/* Search & Place Filter */}
              {entries.length > 0 && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-[#8A8A84] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search reflections, places..."
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white border border-[#E6E6E2] text-sm text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#141413]"
                    />
                  </div>

                  {knownPlaceNames.length > 0 && (
                    <select
                      aria-label="Filter by place"
                      value={placeFilter}
                      onChange={(e) => setPlaceFilter(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#E6E6E2] text-sm text-[#141413] focus:outline-none focus:border-[#141413] cursor-pointer"
                    >
                      <option value="all">All places</option>
                      {knownPlaceNames.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </section>

            {/* Interactive Segmented Mood / Archive Filter Bar */}
            {entries.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {(
                  [
                    { id: 'all', label: 'All Entries' },
                    { id: 'focused', label: 'Focused' },
                    { id: 'reflective', label: 'Reflective' },
                    { id: 'grateful', label: 'Grateful' },
                    { id: 'challenged', label: 'Challenged' },
                    { id: 'energized', label: 'Energized' },
                    { id: 'calm', label: 'Calm' },
                    { id: 'archived', label: 'Archived' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFeedFilter(tab.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      feedFilter === tab.id
                        ? 'bg-[#141413] text-white'
                        : 'text-[#5E5E5A] hover:text-[#141413] hover:bg-[#EFEFEC]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            {/* Empty State vs Editorial Media Grid */}
            {entries.length === 0 ? (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-[#E6E6E2] rounded-2xl overflow-hidden">
                <div className="lg:col-span-6 p-8 sm:p-10 flex flex-col justify-between space-y-6">
                  <div className="space-y-4">
                    <p className="text-xs text-[#5E5E5A]">Day 1 · Private Archive</p>
                    <h2
                      className="text-2xl sm:text-3xl font-normal tracking-tight text-[#141413]"
                      style={{ textWrap: 'balance' }}
                    >
                      Record your first video journal entry
                    </h2>
                    <p className="text-sm sm:text-base text-[#5E5E5A] leading-relaxed">
                      Upload a video straight from your phone or record live with your camera. Talk
                      about what is on your mind, where you are today, and how your consistency feels.
                      After saving, you can trim, color-grade, rotate, chapter, and export your clip
                      privately in the studio.
                    </p>
                  </div>

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => setShowUploadModal(true)}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#D9381E] text-white text-sm font-semibold hover:bg-[#BF2F18] transition-colors cursor-pointer min-h-[48px]"
                    >
                      <Plus className="w-4 h-4" />
                      Upload or Record First Video
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 min-h-[260px] bg-[#141413]">
                  {!emptyHeroFailed ? (
                    <img
                      src={EMPTY_HERO_IMAGE}
                      alt="Minimalist morning desk with smartphone and journal ready for a reflection"
                      referrerPolicy="no-referrer"
                      onError={() => setEmptyHeroFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/60 p-8">
                      <Film className="w-8 h-8" />
                    </div>
                  )}
                </div>
              </section>
            ) : filteredEntries.length === 0 ? (
              <div className="bg-white border border-[#E6E6E2] rounded-2xl p-10 text-center space-y-3">
                <p className="font-editorial text-xl text-[#141413]">
                  No entries match this filter
                </p>
                <p className="text-sm text-[#5E5E5A]">
                  Try clearing your search or switching back to all entries.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFeedFilter('all');
                    setPlaceFilter('all');
                  }}
                  className="px-4 py-2 rounded-lg bg-[#141413] text-white text-xs font-medium cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                {filteredEntries.map((entry, idx) => {
                  const hasLocalVideo = localClipIds.has(entry.id);
                  const trimmedSec =
                    entry.editConfig.trimEnd > entry.editConfig.trimStart
                      ? entry.editConfig.trimEnd - entry.editConfig.trimStart
                      : entry.durationSec;
                  const isFeatured = idx === 0 && filteredEntries.length > 2 && feedFilter === 'all' && !searchQuery;

                  return (
                    <article
                      key={entry.id}
                      onClick={() => setActiveEditorEntryId(entry.id)}
                      className={`group bg-white border border-[#E6E6E2] hover:border-[#141413]/40 rounded-2xl overflow-hidden flex flex-col transition-colors cursor-pointer ${
                        isFeatured ? 'md:col-span-2 lg:col-span-2' : ''
                      }`}
                    >
                      {/* Media Cover */}
                      <div
                        className={`relative bg-[#141413] overflow-hidden ${
                          isFeatured ? 'aspect-[16/9] lg:aspect-[21/10]' : 'aspect-video'
                        }`}
                      >
                        {entry.thumbnailDataUrl ? (
                          <img
                            src={entry.thumbnailDataUrl}
                            alt={entry.title}
                            referrerPolicy="no-referrer"
                            style={{ filter: computeCssFilter(entry.editConfig) }}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-white/60 gap-2">
                            <Film className="w-7 h-7" />
                            <span className="text-xs">{entry.fileName || 'Video clip'}</span>
                          </div>
                        )}

                        {/* Scrim + Bottom Timecode & Play Affordance */}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-end justify-between p-4">
                          <div className="flex items-center gap-2 text-white">
                            <span className="w-9 h-9 rounded-full bg-white/95 text-[#141413] flex items-center justify-center group-hover:bg-[#D9381E] group-hover:text-white transition-colors">
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </span>
                            <span className="text-xs font-medium text-white/95">
                              {hasLocalVideo ? 'Watch & Edit' : 'Open Entry'}
                            </span>
                          </div>

                          <div className="font-mono text-xs text-white/90 tabular-nums">
                            {formatTimecode(trimmedSec)}
                          </div>
                        </div>
                      </div>

                      {/* Editorial Card Copy — Zero Pill Enclosures */}
                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <p className="text-xs text-[#5E5E5A] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-mono tabular-nums">
                              {formatEditorialDate(entry.recordedDate)}
                            </span>
                            {entry.placeName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{entry.placeName}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{MOOD_LABELS[entry.mood]}</span>
                          </p>

                          <h2 className="font-editorial text-xl font-normal text-[#141413] group-hover:text-[#D9381E] transition-colors leading-snug line-clamp-2">
                            {entry.title}
                          </h2>

                          {entry.reflection && (
                            <p className="text-sm text-[#5E5E5A] leading-relaxed line-clamp-2">
                              {entry.reflection}
                            </p>
                          )}
                        </div>

                        <div className="pt-3 border-t border-[#F0F0EC] flex items-center justify-between gap-3 text-xs text-[#5E5E5A]">
                          <span className="font-mono tabular-nums text-[#141413]">
                            Consistency {entry.consistencyScore}/5
                          </span>

                          <span className="inline-flex items-center gap-1.5 truncate">
                            {entry.chapters.length > 0 && (
                              <span>
                                {entry.chapters.length}{' '}
                                {entry.chapters.length === 1 ? 'chapter' : 'chapters'}
                              </span>
                            )}
                            {entry.chapters.length > 0 && entry.tags.length > 0 && (
                              <span aria-hidden="true">·</span>
                            )}
                            {entry.tags.length > 0 && (
                              <span className="truncate">{entry.tags.slice(0, 2).join(' / ')}</span>
                            )}
                            {entry.chapters.length === 0 && entry.tags.length === 0 && (
                              <span className="inline-flex items-center gap-1">
                                <SlidersHorizontal className="w-3 h-3" />
                                Edit studio
                              </span>
                            )}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </div>
        ) : activeSection === 'consistency' ? (
          <ConsistencyView
            uid={user.uid}
            profile={profile}
            entries={entries}
            onOpenEntry={(entry) => setActiveEditorEntryId(entry.id)}
          />
        ) : activeSection === 'places' ? (
          <PlacesView
            uid={user.uid}
            entries={entries}
            places={places}
            onOpenEntry={(entry) => setActiveEditorEntryId(entry.id)}
          />
        ) : (
          <PrivacyView
            user={user}
            profile={profile}
            entries={entries}
            places={places}
            vaultClipCount={vaultClipCount}
            vaultBytes={vaultBytes}
            onLockNow={() => setIsCurtainLocked(true)}
            onSignOut={handleSignOut}
            onVaultPurged={() => void refreshVaultStats(user.uid)}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (Thumb-Zone Ergonomics) */}
      <nav
        aria-label="Primary navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E6E6E2]"
      >
        <div className="grid grid-cols-4 h-[60px]">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveSection(id)}
                className={`flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                  active ? 'text-[#D9381E]' : 'text-[#5E5E5A]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Upload / Camera Capture Modal */}
      {showUploadModal && (
        <UploadCaptureModal
          uid={user.uid}
          existingPlaces={knownPlaceNames}
          onClose={() => setShowUploadModal(false)}
          onCreated={(entryId, openEditor) => {
            setShowUploadModal(false);
            void refreshVaultStats(user.uid);
            setActiveSection('journal');
            if (openEditor) {
              setActiveEditorEntryId(entryId);
            }
          }}
        />
      )}

      {/* Fullscreen Video Editor & Theater Studio */}
      {activeEditorEntry && (
        <VideoEditorStudio
          uid={user.uid}
          entry={activeEditorEntry}
          existingPlaces={knownPlaceNames}
          onClose={() => setActiveEditorEntryId(null)}
          onDeleted={() => setActiveEditorEntryId(null)}
          onVaultChanged={() => void refreshVaultStats(user.uid)}
        />
      )}
    </div>
  );
}
