# FigPad

An iPad app for using the Figma editor with touch and Apple Pencil. It shows figma.com in a web view and turns touch and Pencil input into the mouse, trackpad and keyboard input the editor expects. Gestures work like Procreate: the Pencil edits, fingers navigate.

FigPad is a private project for personal use. It isn't affiliated with Figma. It's built for the iPad mini (A17 Pro) with Apple Pencil Pro, on iPadOS 26 or later. [PLAN.md](PLAN.md) has the design and the phases.

**Status:** ready for the first run on the iPad: sign in, open a file and edit it. The [device checklist](#device-checklist) below is what to try first; it's what proves the approach, since only the iPad can show how Figma's editor takes the bridge's input.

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

### Signing in and opening files

FigPad opens figma.com's file browser. Sign in the same way as in a browser:

- **Email and password** work as usual.
- **Continue with Google** opens Google's sign-in in a sheet. When you finish, the sheet closes and Figma signs you in. If Google says the browser or app may not be secure, close the sheet and sign in with email instead. If your account only uses Google, set a password first with **Reset password** on the sign-in page.

You stay signed in between launches, and FigPad reopens the last file. A file you open from the file browser opens in place, even if Figma would use a new tab. Links to other sites open in a Safari sheet. FigPad doesn't let pages switch you to other apps, such as the Figma app.

### The bar

The glass bar at the top has:

- **Back**, after you've moved from page to page
- **Files**, for Figma's file browser
- **Reload**
- **Keyboard**, on a Figma file: brings the on-screen keyboard up for the text you're editing, or puts it away
- **FigPad**, for FigPad's settings. The dot is green while editor input is on.

To move the bar, open **FigPad**, and under **Display**, change **Bar position**. Short notices, such as "Nothing to type into", show under the bar.

### Gestures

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

Other Figma pages, like the file browser and sign-in, keep normal touch scrolling and tapping. To use the gestures in the file browser too, open **FigPad**, and under **Page**, choose **Editor and files**. Then double-tap opens a file and press and hold right-clicks, as with a mouse.

### Typing

Figma keeps a hidden text input ready for shortcuts. Normally, iPadOS would bring up the keyboard every time you tapped the canvas, so FigPad keeps it down until you want it:

- Double-tap a text layer to edit it, and the keyboard comes up. Other double taps, such as into a group or a vector, leave it down.
- Tap **Keyboard** in the bar to bring it up or put it away at any time.
- Text fields in Figma's panels, like a layer name or a size, bring it up when you tap them.

While the keyboard is up, the editor shrinks to the space above it. To keep the editor full size instead, open **FigPad**, and under **Keyboard**, turn off **Shrink the editor above the keyboard**. The **On-screen keyboard** setting can also keep the keyboard down until you tap **Keyboard** (**Button only**), or leave it all to iPadOS (**System**).

A hardware keyboard works throughout, including Figma's shortcuts.

### Clipboard and downloads

When FigPad first pastes from another app, iPadOS asks for permission. To stop it asking, go to **Settings → Apps → FigPad → Paste from Other Apps** and choose **Allow**.

Exports and other downloads open the share sheet when they finish, so you can save them to Files or send them.

### FigPad settings

Tap **FigPad** in the bar:

- **Page:** Figma or the built-in test page, and which pages get the gestures
- **Keyboard:** when the on-screen keyboard comes up
- **Input:** timing numbers
- **Gestures:** gesture settings
- **Events sent to the page:** how input reaches Figma. **Look like a Mac to Figma** is on, so Figma uses its desktop editor.
- **Display:** interface scale and where the bar sits
- **Try it:** undo, redo, cut, copy, paste, modifier keys to hold, and an input trace recorder
- **Log:** what happened, with **Share report** to send it along with your settings and device

If Figma stops (usually from running out of memory on a very large file), FigPad reloads it and says so.

## Device checklist

Run each item on the iPad. Note the numbers from the FigPad panel. If something fails:

1. Open the FigPad panel and tap **Record input trace**.
2. Repeat the gesture.
3. Tap **Stop recording**, then **Share** the trace.
4. Under **Log**, tap **Share report**, and send the trace and the report together.

### Sign in and open a file

- [ ] **Sign in:** with email and password, or with **Continue with Google** in its sheet. The sheet closes by itself and the file browser appears.
- [ ] **Mac mode:** under **Log**, a line says "Page sees no touch screen, a mouse".
- [ ] **Open a file:** tapping a file in the file browser opens it in place, and **Back** returns to the file browser.
- [ ] **Editor input:** the dot on **FigPad** turns green on the file.
- [ ] **Reopen:** quit FigPad from the app switcher and open it again. You're still signed in and the file reopens.
- [ ] **Links:** a link to another site, for example in Figma's help menu, opens in a Safari sheet.
- [ ] **Export:** export a frame as PNG from the properties panel. The share sheet offers the file.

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
- [ ] **Text field:** tapping it brings up the keyboard, and typing works. **Rename** does the same.
- [ ] **Hidden input:** a tap on the canvas leaves the keyboard down. A double tap on the "Double-tap to edit this text" box brings it up, and the panel at the top right says "keyboard allowed". A double tap elsewhere leaves it down.
- [ ] **Keyboard button:** after a tap on the canvas, **Keyboard** in the bar brings the keyboard up and puts it away again.
- [ ] **Pointer lock:** dragging **Angle** sideways with the Pencil changes it, even past the panel's edge.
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
- [ ] **Keyboard stays down:** taps on the canvas don't bring up the keyboard. Under **Log**, a "Focus:" line names Figma's hidden text input and says the keyboard was kept down.
- [ ] **Text layers:** a double tap on a text layer brings up the keyboard, and typing edits the text. The editor shrinks above the keyboard, and **Keyboard** in the bar puts it away. Under **Log**, note what the "Double tap" line says.
- [ ] **Other double taps:** a double tap into a group or on a vector leaves the keyboard down.
- [ ] **New text:** with the Text tool (T), tap the canvas, then tap **Keyboard** and type.
- [ ] **Panel fields:** tapping a field in the properties panel, such as the width, brings up the keyboard.
- [ ] **Number scrubbing:** dragging a field's label sideways with the Pencil, such as **W** or the rotation icon, changes the value.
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
