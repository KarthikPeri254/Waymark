# Waymark

**A private, owner-only video journal for documenting daily reflections, personal consistency, and the places along your journey.**

[![React](https://img.shields.io/badge/React-19-141413?style=flat-square)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-141413?style=flat-square)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-141413?style=flat-square)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-141413?style=flat-square)](https://tailwindcss.com)
[![Firebase](https://img.shields.io/badge/Firebase-Auth_%26_Firestore-D9381E?style=flat-square)](https://firebase.google.com)

---

## Overview

Waymark is built for an audience of one. It provides a calm, distraction-free personal archive where you can upload videos recorded on your phone (or capture directly from your camera), trim and color-grade clips in a browser-based editing studio, log every city or location you visit, and track your long-term consistency rhythm—while keeping raw video footage strictly local to your device.

---

## Key Features

### Phone Video Upload & Live Camera Capture
- **Mobile & Desktop Upload**: Drag-and-drop or select MP4, MOV, WebM, and M4V clips directly from your phone camera roll.
- **Direct Camera Recording**: Record spoken reflections live via the browser `MediaRecorder` API with real-time duration counter and instant preview.
- **Automatic Cover Frame Extraction**: Generates a lightweight compressed JPEG cover frame (`< 160 KB`) for clean visual browsing across devices.

### Built-In Non-Destructive Video Editor Studio
- **Interactive Trim Timeline**: Visual scrubber with exact In/Out trim bounds and loop playback strictly within your cut.
- **Film Looks & Color Grading**: Five curated documentary presets (`Natural`, `Warm 35mm`, `Monochrome`, `Golden Hour`, `Cool Slate`) plus fine Brightness, Contrast, and Saturation controls.
- **Orientation, Audio & Speed**: Rotate phone clips (`0° / 90° / 180° / 270°`), horizontal mirror flip, playback speed (`0.75x–1.5x`), volume, and mute controls.
- **Timestamped Chapters & Lower-Third Captions**: Mark key thoughts along the timeline and optionally overlay a clean title and place/date stamp.
- **100% Local Video Export**: Render and download your trimmed, color-graded, rotated, and captioned clip as a `.webm` file directly in the browser via HTML5 Canvas, Web Audio API, and `MediaRecorder`.

### Consistency & Progress Ledger
- **84-Day (12-Week) Rhythm Matrix**: Interactive daily calendar heatmap color-weighted by your self-rated consistency score (`1–5`).
- **Real Streak Tracking**: Computes current streak, longest streak, 30-day active days, weekly target progress, and total minutes documented.
- **Personal Commitment**: Set and update your personal intention statement and weekly target cadence (`1–7` days).

### Journey Geography (Places Log)
- **Location-Grouped Archive**: Automatically gathers every place tagged across your video entries alongside custom journey stops.
- **Optional GPS Capture**: One-tap browser geolocation tagging or manual city/region entry, with chronological video trails per location.

### Privacy & Security Controls
- **Privacy Curtain Lock**: One-click screen lock and optional automatic tab-hide lock for instant physical privacy.
- **Portable Archive Backup**: Export all written reflections, chapters, edit configurations, and places as a local JSON backup at any time.
- **Local Vault Management**: Inspect exact local browser storage usage (`MB` and clip count) and purge cached raw clips on shared machines without deleting synced reflections.

---

## Security & Privacy Architecture

Waymark enforces defense-in-depth across authentication, database access, and raw media handling:

1. **Verified Owner-Only Firestore Isolation**: Every document lives under `/users/{userId}` and requires an authenticated, email-verified Google session (`request.auth.token.email_verified == true`) matching both the document path and immutable `ownerId`.
2. **Default-Deny Hardened Rules**: `firestore.rules` starts with a global `allow read, write: if false;` catch-all, forbids listing `/users`, enforces strict schema validation blueprints (`hasAll` + `hasOnly`), validates server timestamps (`request.time`), enforces action-scoped `affectedKeys().hasOnly(...)` updates, and caps all string/array lengths.
3. **Local-Only Raw Video Vault**: Raw video blobs never leave your device unless you explicitly export them. Clips are stored strictly inside browser IndexedDB keyed by `${ownerId}:${entryId}` and can be re-linked on any secondary device.
4. **Validated Media & Inputs**: Client-side sanitization mirrors `firebase-blueprint.json` and `firestore.rules` verbatim, including strict JPEG base64 prefix checks on cover thumbnails.

For the full threat model, data invariants, and adversarial test cases, see [`docs/SECURITY.md`](docs/SECURITY.md) and [`tests/firestore.rules.test.ts`](tests/firestore.rules.test.ts).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8 |
| **Styling** | Tailwind CSS v4, Fraunces / Plus Jakarta Sans / JetBrains Mono |
| **Icons** | Lucide React |
| **Authentication** | Firebase Auth (Google Sign-In via Popup) |
| **Cloud Metadata Sync** | Cloud Firestore (Enterprise / Standard) with hardened rules |
| **Local Video Storage** | Browser IndexedDB (`waymark_private_video_vault`) |
| **Local Video Export** | HTML5 Canvas, Web Audio API, `MediaRecorder` |
| **Rules Verification** | ESLint + `@firebase/eslint-plugin-security-rules` |

---

## Project Structure

```text
waymark/
├── docs/
│   └── SECURITY.md                     # Threat model, invariants & Dirty Dozen cases
├── public/
│   └── favicon.ico                     # Application icon
├── src/
│   ├── assets/
│   │   └── images/                     # Documentary editorial imagery
│   ├── components/
│   │   └── common/
│   │       └── ErrorBoundary.tsx       # Resilient top-level React error boundary
│   ├── features/
│   │   ├── auth/
│   │   │   └── SignInGate.tsx          # Editorial welcome & Google sign-in screen
│   │   ├── consistency/
│   │   │   └── ConsistencyView.tsx     # 84-day rhythm grid, streaks & commitment
│   │   ├── journal/
│   │   │   └── UploadCaptureModal.tsx  # Phone upload & live camera capture modal
│   │   ├── places/
│   │   │   └── PlacesView.tsx          # Journey geography & location video trails
│   │   ├── privacy/
│   │   │   └── PrivacyView.tsx         # Vault status, JSON export & cache controls
│   │   └── studio/
│   │       └── VideoEditorStudio.tsx   # Non-destructive video editor & exporter
│   ├── services/
│   │   ├── firebase.ts                 # Firebase SDK init, connection check & error wrapper
│   │   ├── journalService.ts           # Schema-synchronized Firestore CRUD & listeners
│   │   └── videoVault.ts               # Owner-scoped IndexedDB raw video vault
│   ├── types/
│   │   └── journal.ts                  # Domain models, schema limits & sanitizers
│   ├── utils/
│   │   ├── consistency.ts              # Streak & 84-day calendar analytics
│   │   └── videoExport.ts              # Local Canvas + Web Audio video exporter
│   ├── App.tsx                         # Main authenticated shell & responsive navigation
│   ├── index.css                       # Tailwind v4 theme & editorial controls
│   └── main.tsx                        # Application bootstrap
├── tests/
│   └── firestore.rules.test.ts         # Adversarial Firestore security rules test spec
├── .env.example                        # Environment variable template
├── eslint.config.mjs                   # Firestore security rules linter configuration
├── firebase-applet-config.json         # Firebase web app configuration
├── firebase-blueprint.json             # Canonical Firestore entity & path schema
├── firestore.rules                     # Production owner-only Firestore security rules
├── index.html                          # HTML entry point & Google Fonts
├── package.json                        # Dependencies and scripts
├── tsconfig.json                       # TypeScript compiler configuration
└── vite.config.ts                      # Vite bundler configuration
```

---

## Getting Started

### Prerequisites
- **Node.js** `>= 20` (or **Bun** `>= 1.2`)
- A **Firebase project** with **Google Authentication** and **Cloud Firestore** enabled

### 1. Clone & Install

```bash
git clone https://github.com/KarthikPeri254/waymark.git
cd waymark
npm install
```

### 2. Configure Firebase

Ensure `firebase-applet-config.json` in the project root contains your Firebase web configuration:

```json
{
  "projectId": "your-firebase-project-id",
  "appId": "your-firebase-app-id",
  "apiKey": "your-firebase-web-api-key",
  "authDomain": "your-project.firebaseapp.com",
  "firestoreDatabaseId": "(default)",
  "storageBucket": "your-project.firebasestorage.app",
  "messagingSenderId": "your-sender-id"
}
```

Deploy the hardened security rules to your Firebase project:

```bash
firebase deploy --only firestore:rules
```

### 3. Run Locally

```bash
npm run dev
```

The app starts on `http://localhost:3000`.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the local Vite development server on port `3000` |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run strict TypeScript type-checking (`tsc --noEmit`) |
| `npm run lint:rules` | Lint `firestore.rules` with `@firebase/eslint-plugin-security-rules` |

---

## Author

Built and maintained by **[KarthikPeri254](https://github.com/KarthikPeri254)**.
