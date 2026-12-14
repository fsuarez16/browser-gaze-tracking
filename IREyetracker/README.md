# IR Eye Tracker

IR Eye Tracker is a browser-based near-infrared gaze tracker. It measures the displacement between the pupil or iris center and the first corneal reflection (P1), then calibrates that signal to screen coordinates.

## Features

- Live gaze cursor, eye crops, and pupil, iris, and glint overlays.
- Nine-point calibration and independent five-point validation with accuracy and precision metrics.
- 2D PCCR and experimental 3D head/eye geometry, with a fixation review and single-target retries.
- One-light tracking and two-light fallback with a separate calibration for each reflection.
- JavaScript pupil detection, Świrski WebAssembly pupil detection, and mesh or pixel-based iris tracking.
- Local session export, eye-image diagnostics, and browser replay.

## Run locally

From this folder, use a recent Node.js release and run:

```sh
npm start
```

Open [localhost:4173](http://localhost:4173) in a desktop browser. The browser-ready WebAssembly files are included. Camera access requires localhost or HTTPS. Face-mesh mode downloads MediaPipe code and model assets when needed.

## Use the app

1. Connect a compatible near-IR camera and use an illuminator with documented eye exposure conditions for your setup. Keep the camera and lights fixed.
2. Start the camera. Check that the selected eye and a compact P1 reflection are visible at the center and corners.
3. Calibrate, review the fixation plot, and repeat a target if needed. In two-light mode, show both glints initially so the app can identify them.
4. Validate independently and review the measured accuracy, precision, and tracking coverage before recording.
5. Export a session or capture an eye sample for local replay.

The preset requests 1280 × 800 at 120 fps when available and analyzes up to 20 frames per second by default. The camera panel reports the format delivered by the browser. Explicit settings persist in the same browser. The app processes camera frames locally. Diagnostic exports can contain selected-eye images.

## Development

```sh
npm run check
npm test
```

The native build starts with `npm run prepare:swirski`. Native build instructions and pinned dependency revisions are in the files under `native/`. Keep the browser runtime and its license notices together in `wasm/`. The bundled detector uses [Świrski pupiltracker](https://github.com/LeszekSwirski/pupiltracker), OpenCV, and Emscripten. See [third-party notices](wasm/THIRD-PARTY-NOTICES.txt).
## Credits

The WebAssembly pupil detector is adapted from Lech Świrski’s MIT-licensed pupiltracker. [Upstream source](https://github.com/LeszekSwirski/pupiltracker) · [Bundled MIT license](wasm/LICENSE-swirski.txt)

Lech Świrski, Andreas Bulling, and Neil Dodgson published the underlying method in *Robust real-time pupil tracking in highly off-axis images* (ETRA 2012). [Paper](https://www.cl.cam.ac.uk/research/rainbow/projects/pupiltracking/files/Swirski%2C%20Bulling%2C%20Dodgson%20-%202012%20-%20Robust%20real-time%20pupil%20tracking%20in%20highly%20off-axis%20images.pdf)
