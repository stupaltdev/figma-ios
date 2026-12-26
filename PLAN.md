# FigPad plan

FigPad is a personal iPad app that hosts the Figma web editor and makes it work properly with touch and Apple Pencil. It runs on one iPad mini (A17 Pro) with an Apple Pencil Pro. It is installed from Xcode with a free Apple ID and is never published.

## Decisions

| Topic | Decision |
|---|---|
| Distribution | Personal only. Installed from Xcode with a free Apple ID; builds expire after 7 days and are reinstalled. No TestFlight, no App Review. |
| Approach | Host the real editor in a `WKWebView`. Figma's REST API cannot edit the canvas, so a native editor is not possible. |
| Input layer | JavaScript-first: a script injected at page start intercepts touch and Pencil pointer events, classifies them, and re-sends them as mouse, wheel and keyboard input. A thin native layer handles what only UIKit can: Pencil squeeze and double-tap, haptics, the hold ring, settings. Fallback if the editor ignores synthetic events: a native overlay that injects events with `evaluateJavaScript`. |
| Gesture model | Procreate-style split: the Pencil edits, fingers navigate and trigger shortcuts. One-finger drag pans. |
| Minimum OS | iPadOS 26 (first with Liquid Glass), built with the current Xcode, tested on iPadOS 27. |
| UI | Native Liquid Glass controls float over the canvas. Figma's own panels stay as web UI. |
| Device | iPad mini (A17 Pro): 8.3", 1133 × 744 pt landscape, 60 Hz. Apple Pencil Pro: hover, squeeze, double-tap, barrel roll, haptics. |

## Gestures

### Fingers (on the canvas)
| Gesture | Action |
|---|---|
| 1-finger drag | Pan, with momentum |
| 2-finger drag / pinch | Pan / zoom around the pinch point. Rotation ignored. |
| Quick pinch in | Zoom to fit |
| 1-finger tap / double tap | Click / double-click |
| 1-finger press and hold | Right-click: ring fills, haptic, context menu |
| 2-finger tap (hold repeats) | Undo |
| 3-finger tap (hold repeats) | Redo |
| 3-finger swipe down | Native Edit menu (Cut, Copy, Paste, Duplicate, Delete) |
| 4-finger tap | Toggle Focus mode (Figma's panels hidden) |
| Finger resting while the Pencil drags | Shift |

Over Figma's panels, the same mapping applies: one-finger drag scrolls the panel (wheel events), taps click. Taps on text fields pass through to WebKit so the keyboard appears.

A **Touch edits** toggle makes one-finger drag select and move, for use without the Pencil.

### Apple Pencil
| Input | Action |
|---|---|
| Tap / drag | Click / drag with the current tool, sent instantly, every sample (up to 240/s) |
| Hover | Mouse move (hover highlights, snapping guides, pen preview) |
| Press and hold | Still for 500 ms: release at the same spot, then right-click. A press that moves first is a drag. |
| Double-tap / squeeze | Follows the system Pencil setting: last tool, or the glass tool palette at the tip |
| Barrel roll | Unused for now |

### Arbitration rules
1. The Pencil never waits: its press goes out on contact.
2. One finger waits until the gesture is clear (movement past the slop, a second finger, the hold timer, or lift), then replays from the original touch point.
3. Double taps never delay the first tap: the second tap is sent with a click count of 2.
4. Palm rejection: contacts larger than a threshold are ignored; while the Pencil is down, new fingers can only act as modifiers.
5. WebKit's own gestures (scroll, zoom, text selection, callouts) are blocked on editor pages only. Other Figma pages (file browser, sign-in) keep normal touch behaviour.
6. The engine is a pure function of timestamped input, so recorded touch traces replay as tests.

## Native Liquid Glass UI (designed for the iPad mini)
- **Focus mode is the default**: canvas fills the screen, Figma's panels come back on demand (4-finger tap or side bar button).
- **Squeeze palette**: glass buttons that morph out at the Pencil tip: Move, Frame, Shape, Pen, Text, Hand, Comment, Undo, Redo, Panels. Haptic tick on pick.
- **Side bar** on either edge: Undo, Redo, held Shift / Option / Command, Touch edits, and a "⋯" menu (Files, share, settings). It can tuck into the edge.
- **Focus tool bar**: slim glass bar replacing Figma's bottom tool bar, sending Figma's one-key tool shortcuts.
- **Hold ring and haptics**: native layer; `UICanvasFeedbackGenerator` so a Pencil Pro buzzes in the hand.
- **Edit menu**: Cut, Copy, Paste go through the web view's standard edit actions so the real clipboard works.
- **iPad menu bar**: Edit, View, Tools commands with shortcuts.
- **Interface scale**: shrinks Figma's web UI (85–100%) to fit the small screen.
- **On-screen keyboard**: keep the text being edited visible above it.
- Stays as Figma web UI: layers, properties, context menu, comments, dialogs (they show live document state no outside API can read).
- Regular (not clear) glass over busy designs; test at both ends of iPadOS 27's glass strength setting.

## Development setup
- Code is written in this repo and pushed to a branch. GitHub Actions runs the engine tests and compiles the app on every push.
- On the Mac: pull, open `FigPad.xcodeproj`, press Run with the iPad connected (USB-C once, then Wi-Fi).
- Signing uses a free Apple ID ("Personal Team"). The team ID lives in a git-ignored `Config/Signing.xcconfig`, written by `scripts/setup-signing.sh`.
- Debugging: Safari Web Inspector for the injected script, Xcode for the app, and an in-app diagnostics panel with a touch trace recorder.

## Phases
Phase 0 and most of phases 1 and 4 are written and build in CI; none of it has run on the iPad yet. Written so far: the web view, input bridge and diagnostics (0); sign-in pop-ups, downloads, crash recovery, interface scale and a glass bar with Back, Files, Reload and Keyboard (1); keyboard control for text and the clipboard through edit actions (4).

| Phase | Goal | Done when |
|---|---|---|
| **0. Setup and test run** | First build on the iPad, then prove the approach | Xcode project and CI in place; a build with the web view, input bridge and diagnostics runs on the iPad; the device checklist in the README passes (synthetic events drive the canvas, WebKit gestures blocked, latency under a frame, Pencil hover and coalesced samples arrive, clipboard via edit actions, keyboard for text layers, layout at the mini's size, squeeze reaches the app) |
| 1. App shell | A usable wrapper | Sign-in (incl. Google popups), downloads, crash recovery, Focus mode, interface scale, window-control insets |
| 2. Gesture engine | All gestures, tuned on device | Every gesture works on the iPad; recorded traces pass as tests; press and hold reliable for finger and Pencil |
| 3. Liquid Glass interface | Compact native controls | Side bar, Focus tool bar, squeeze palette, Edit menu, menu bar, settings |
| 4. Text and files | Getting content in and out | Keyboard for text, clipboard, drag and drop, Files import |
| 5. Polish | Daily use | Gesture settings, large-file performance, weekly reinstall script |
| 6. Optional | Native file browser | Glass sidebar and thumbnail grid from Figma's REST API with a personal access token in the Keychain (recents tracked locally; teams added by pasting a team link) |

## Risks
1. The editor ignores untrusted events or relies on real pointer capture or pointer lock → capture and pointer lock are emulated in the bridge; fall back to the native overlay. See "Checked on figma.com" below; only the iPad can settle this.
2. Figma changes its DOM → depend only on the canvas element and standard events.
3. WebKit keyboard and focus limits for text editing → `inputmode` on Figma's hidden input keeps the keyboard down, and WebKit's private input delegate lets the keyboard button start typing into an input focused from script (allowed: the app is never uploaded to Apple).
4. Memory limits on very large files.

## Checked on figma.com
Signed out, in headless Chromium with FigPad's user agent (December 2026):
- Figma counts a Mac user agent with more than 2 touch points as an iPad, and an iPad as a mobile device (`isIpad` and `isMobileDevice` in its browser detection). The bridge reports 0 touch points (on by default), so Figma serves its desktop editor.
- "Continue with Google" opens `/start_google_sso` in a 600×600 window, then polls every 250 ms for a cookie the window sets. It fails only if the window closes first. FigPad's sign-in sheet shares cookies and stays open until Figma closes it.
- Figma's shared libraries check `isTrusted` only for analytics. React Aria's screen-reader heuristics accept the bridge's events.
- With the bridge injected, the sign-in and Community pages load with no script errors.
- The editor's own code isn't served to signed-out visitors, so how it takes synthetic input is left to the device checklist.
