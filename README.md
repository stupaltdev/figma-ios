# FigPad

An iPad app for using the Figma editor with touch and Apple Pencil. It shows figma.com in a web view and turns touch and Pencil input into the mouse, trackpad and keyboard input the editor expects. Gestures work like Procreate: the Pencil edits, fingers navigate.

FigPad is a private project for personal use. It isn't affiliated with Figma. It's built for the iPad mini (A17 Pro) with Apple Pencil Pro, on iPadOS 26 or later. [PLAN.md](PLAN.md) has the design and the phases.

**Status:** Phase 0. The goal is to get the first build onto the iPad and prove the approach with the device checklist below.

## Install on your iPad (free Apple ID)

You need a Mac with Xcode 26 or later, and the iPad on iPadOS 26 or later.

1. Clone this repository and open `FigPad.xcodeproj` in Xcode.
2. Select the **FigPad** target, then go to **Signing & Capabilities** → **Team**. Add your Apple ID if Xcode asks, then choose "*Your Name* (Personal Team)".
3. In Terminal, in the repository, run `scripts/setup-signing.sh`. It moves your team into `Config/Signing.xcconfig`, which isn't committed, so pulling updates never conflicts with your signing.
4. If Xcode says the bundle identifier isn't available, pick your own: `scripts/setup-signing.sh ABCDE12345 com.yourname.FigPad` (with your team ID).
5. Connect the iPad with USB-C. On the iPad, turn on **Settings → Privacy & Security → Developer Mode** and restart when asked.
6. In Xcode, choose the iPad as the run destination and press **Run** (⌘R).
7. The first time only, on the iPad, go to **Settings → General → VPN & Device Management**, select your Apple ID and tap **Trust**.

After the first install you can run over Wi-Fi: in **Window → Devices and Simulators**, select the iPad and turn on **Connect via network**.

A build signed with a free Apple ID stops opening after 7 days. Press Run again to reinstall it; your Figma sign-in is kept. A free Apple ID can have up to three such apps on a device at once.

## Using it

On a Figma file:

| Input | Does |
|---|---|
| Pencil tap, drag | Click, drag with the current tool |
| Pencil hover | Moves the mouse (hover outlines, pen preview) |
| Pencil press and hold | Right-click |
| One-finger drag | Pan (over a panel, scroll it) |
| Two-finger drag, pinch | Pan and zoom |
| Quick pinch in | Zoom to fit |
| One-finger tap, double tap | Click, double-click |
| One-finger press and hold | Right-click |
| Two-finger tap, three-finger tap | Undo, redo (hold to repeat) |
| Three-finger swipe down | Edit menu (Undo, Redo, Cut, Copy, Paste) |
| Four-finger tap | Show or hide Figma's panels |
| A finger resting while the Pencil draws | Holds Shift |

Other Figma pages, like the file browser and sign-in, keep normal touch scrolling and tapping.

The **FigPad** button at the top opens FigPad's controls:

- **Page:** Figma or the built-in test page
- **Input:** timing numbers
- **Gestures:** gesture settings
- **Hold keys:** modifier keys to hold
- **Edit:** Cut, Copy and Paste
- **Trace:** an input trace recorder

The green dot means editor input is on.

When FigPad first pastes from another app, iPadOS asks for permission. To stop it asking, go to **Settings → Apps → FigPad → Paste from Other Apps** and choose **Allow**.

## Phase 0 device checklist

Run each item on the iPad. Note the numbers from the FigPad panel. If something fails:

1. Open the FigPad panel and tap **Record input trace**.
2. Repeat the gesture.
3. Tap **Stop recording**, then **Share** the trace.

### Test page

To open it, tap **FigPad**, then under **Page** choose **Test page**.

- [ ] **Pencil drawing:** Pencil strokes draw, and the test page's `trusted` count stays at 0. This means none of WebKit's own mouse events leak through.
- [ ] **Pencil hover:** hovering moves the hover ring, and **Pencil hover per second** goes above 0.
- [ ] **Full Pencil rate:** during a fast stroke, **Samples per move** goes above 1. This means coalesced samples reach the page.
- [ ] **Finger pan and zoom:**
  - A one-finger drag pans, and a two-finger pinch zooms.
  - The page itself never scrolls, zooms or selects text.
- [ ] **Press and hold:**
  - With a finger or the Pencil, the ring fills and the menu opens.
  - With the Pencil, a Pencil Pro also buzzes.
- [ ] **Undo and redo:** a two-finger tap undoes and a three-finger tap redoes.
- [ ] **Text field:** tapping it brings up the keyboard, and typing works.
- [ ] **Lists:** both lists in the left panel scroll with one finger.
- [ ] **Latency:**
  - **Touch → page** averages under 16 ms (one frame).
  - **Bridge handler (max)** stays under 2 ms.
- [ ] **Pencil tap and squeeze:** both show up in the panel with their location.

### Figma

Use a design file you can edit.

- [ ] **Pencil editing:**
  - The Pencil selects and moves layers.
  - It draws frames and shapes.
  - It draws paths with the Pen tool (P).
- [ ] **Hover outlines:** Pencil hover shows Figma's hover outlines.
- [ ] **Canvas navigation:**
  - A one-finger drag pans.
  - A pinch zooms around your fingers.
  - A quick pinch in zooms to fit.

  If zooming feels wrong, try **Pinch zoom as: Gesture events**, or change **Zoom speed**.
- [ ] **Context menu:** a press and hold on a layer opens Figma's context menu.
- [ ] **Undo and redo:** two-finger and three-finger taps undo and redo.
- [ ] **Clipboard:**
  - Copy a layer and paste it, using the panel's Copy and Paste or the three-finger swipe-down menu.
  - Paste text copied in another app.
- [ ] **Text layers:** a double tap on a text layer brings up the keyboard, and typing edits the text.
- [ ] **Panels:** the layers and properties panels scroll with one finger, and their buttons and fields work.
- [ ] **Layout:** Figma fits the mini in landscape and portrait. Try **Interface scale** between 70% and 100%.
- [ ] **Hardware keyboard:** if you have one, shortcuts reach Figma.

To debug the page, connect the iPad to the Mac and open Safari. Choose **Develop →** *your iPad* **→ FigPad** to get Web Inspector on the page inside the app.

## Development

- `FigPad/`: the Swift app, built with SwiftUI and UIKit and using Liquid Glass.
- `WebContent/`: files loaded into the web view:
  - the input bridge, generated by `input-engine`
  - the test page
- `input-engine/`: the TypeScript gesture engine and DOM event dispatcher, with unit and browser tests.
- `Config/`: build settings. Your signing settings go in `Config/Signing.xcconfig`.

To work on the input engine:

```sh
cd input-engine
npm ci
npx playwright install chromium   # once, for the browser tests
npm run check                     # type check, unit tests, rebuild the bridge, browser tests
```

`npm run build` regenerates `WebContent/figpad-bridge.js`. Commit it together with the source change; CI checks that the two match.

On every push, GitHub Actions runs two jobs:

- On Linux, it runs the engine tests.
- On macOS, it builds the app for iOS without signing.
