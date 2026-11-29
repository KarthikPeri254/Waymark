import { useState } from 'react';
import { ArrowRight, Film, Lock, MapPin, ShieldCheck } from 'lucide-react';

interface SignInGateProps {
  onSignIn: () => Promise<void>;
  authError: string | null;
}

const HERO_IMAGE = '/src/assets/images/waymark_hero_journal_1795794652418.jpg';
const COAST_IMAGE = '/src/assets/images/waymark_place_coast_1795794654465.jpg';
const CITY_IMAGE = '/src/assets/images/waymark_place_city_1795794656443.jpg';

export function SignInGate({ onSignIn, authError }: SignInGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [coastImgFailed, setCoastImgFailed] = useState(false);
  const [cityImgFailed, setCityImgFailed] = useState(false);

  const handleSignInClick = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F9F9F8] text-[#141413] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F9F9F8]/95 backdrop-blur-md border-b border-[#E6E6E2]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-editorial text-xl font-medium tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            Waymark
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#5E5E5A]">
            <a
              href="#studio"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Video Studio
            </a>
            <a
              href="#places"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Places Log
            </a>
            <a
              href="#consistency"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Consistency
            </a>
            <a
              href="#security"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Privacy
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleSignInClick}
              disabled={signingIn}
              className="px-4 py-2 rounded-lg bg-[#141413] text-white text-sm font-medium hover:bg-[#2B2B29] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signingIn ? 'Opening Vault...' : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Split-Screen Editorial Hero */}
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-8">
              <div className="space-y-6">
                <p className="text-sm text-[#5E5E5A]">
                  Private video journal · Local media vault · Owner-only archive
                </p>
                <h1
                  className="text-4xl sm:text-5xl lg:text-[3.5rem] font-normal tracking-tight leading-[1.08] text-[#141413]"
                  style={{ textWrap: 'balance' }}
                >
                  A quiet place to speak your mind and trace who you are becoming.
                </h1>
                <p className="text-base sm:text-lg leading-relaxed text-[#5E5E5A] max-w-xl">
                  Upload clips straight from your phone, trim and color-grade each entry in a focused
                  editing room, log the places you travel through, and track your personal consistency
                  without anyone else ever seeing your footage.
                </p>
              </div>

              <div className="space-y-4 pt-2">
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={handleSignInClick}
                    disabled={signingIn}
                    className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#D9381E] text-white text-sm font-semibold hover:bg-[#BF2F18] disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
                  >
                    <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                {authError && (
                  <p className="text-sm text-[#D9381E]" role="alert">
                    {authError}
                  </p>
                )}

                <p className="text-xs text-[#5E5E5A]">
                  Verified Google sign-in locks your reflections behind owner-only database rules.
                  Raw video files stay strictly on your own device.
                </p>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="w-full h-full min-h-[320px] lg:min-h-[460px] rounded-2xl overflow-hidden bg-[#1A1A19] border border-[#E6E6E2]">
                {!heroImgFailed ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Morning sunlight over a quiet desk with a smartphone and journal ready for a daily reflection"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-white/80">
                    <Film className="w-8 h-8 mb-3 text-white/60" />
                    <p className="font-editorial text-xl">Waymark Personal Archive</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 3-column architectural feature strip below hero split */}
          <div
            id="studio"
            className="mt-16 pt-10 border-t border-[#E6E6E2] grid grid-cols-1 md:grid-cols-3 gap-8"
          >
            <div className="space-y-2.5">
              <p className="font-mono text-xs text-[#5E5E5A]">01. Phone Upload & Editing</p>
              <h2 className="text-xl font-medium text-[#141413]">
                Trim, grade, rotate, and chapter every clip
              </h2>
              <p className="text-sm leading-relaxed text-[#5E5E5A]">
                Bring raw recordings straight from your phone camera roll or record live. Cut dead
                air, fix phone orientation, adjust color look, add timestamped moments, and export
                cleanly in your browser.
              </p>
            </div>

            <div id="consistency" className="space-y-2.5">
              <p className="font-mono text-xs text-[#5E5E5A]">02. Consistency & Progress</p>
              <h2 className="text-xl font-medium text-[#141413]">
                See your real rhythm over weeks and months
              </h2>
              <p className="text-sm leading-relaxed text-[#5E5E5A]">
                Rate your consistency each time you speak, keep an honest 84-day streak ledger, and
                revisit earlier entries to hear how your habits and clarity have shifted over time.
              </p>
            </div>

            <div id="security" className="space-y-2.5">
              <p className="font-mono text-xs text-[#5E5E5A]">03. Private By Architecture</p>
              <h2 className="text-xl font-medium text-[#141413]">
                Zero public feeds, owner-locked storage
              </h2>
              <p className="text-sm leading-relaxed text-[#5E5E5A]">
                Every Firestore document is bound to your verified UID with strict field validation
                and zero cross-user read access. Raw video footage never leaves your device unless
                you explicitly export it.
              </p>
            </div>
          </div>
        </section>

        {/* Places & Visual Archive Preview Section */}
        <section id="places" className="border-t border-[#E6E6E2] bg-white py-16">
          <div className="max-w-7xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-sm text-[#5E5E5A]">Journey geography</p>
              <h2 className="text-3xl font-normal tracking-tight text-[#141413]">
                Remember not only what you said, but where you stood when you said it.
              </h2>
              <p className="text-sm sm:text-base leading-relaxed text-[#5E5E5A]">
                Tag each entry with the city, trail, or quiet room where you recorded it. Over time,
                Waymark turns your reflections into a private geography of places you have lived
                through.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <figure className="space-y-3">
                <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#141413] border border-[#E6E6E2]">
                  {!coastImgFailed ? (
                    <img
                      src={COAST_IMAGE}
                      alt="Misty coastal trail at dusk representing outdoor travel journal memories"
                      referrerPolicy="no-referrer"
                      onError={() => setCoastImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/70">
                      <MapPin className="w-7 h-7" />
                    </div>
                  )}
                </div>
                <figcaption className="flex items-center justify-between text-xs text-[#5E5E5A]">
                  <span>Document trips, solitary walks, and turning points</span>
                  <span className="font-mono tabular-nums">GPS optional</span>
                </figcaption>
              </figure>

              <figure className="space-y-3">
                <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#141413] border border-[#E6E6E2]">
                  {!cityImgFailed ? (
                    <img
                      src={CITY_IMAGE}
                      alt="Quiet morning street after rain representing personal chapters in new cities"
                      referrerPolicy="no-referrer"
                      onError={() => setCityImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/70">
                      <Lock className="w-7 h-7" />
                    </div>
                  )}
                </div>
                <figcaption className="flex items-center justify-between text-xs text-[#5E5E5A]">
                  <span>Group reflections by city, neighborhood, or milestone</span>
                  <span className="font-mono tabular-nums">Owner-only</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E6E6E2] bg-[#F9F9F8]">
        <div className="max-w-7xl mx-auto px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#5E5E5A]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#141413]" />
            <span>Waymark Personal Video Journal · Protected by Firebase Auth & Owner-Only Rules</span>
          </div>
          <span>All raw videos stay local to your device</span>
        </div>
      </footer>
    </div>
  );
}
