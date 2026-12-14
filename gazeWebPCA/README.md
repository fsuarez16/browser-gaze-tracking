# PCA-Enhanced Webcam Gaze Tracker

PCA-Enhanced Webcam Gaze Tracker is a privacy-first, browser-native eye-tracking research prototype built with HTML, CSS, and JavaScript. It combines MediaPipe Face Landmarker, OpenCV.js eye preprocessing, native JavaScript PCA, personalized calibration, head-pose compensation, validation, and an in-page gaze cursor.

All camera processing and model training run locally in the browser. No video frames, eye images, or calibration data are uploaded to a server.

> **Research prototype:** This project is not a medical device, accessibility certification tool, or production replacement for dedicated eye-tracking hardware.

## Highlights

- Browser-based webcam capture with MediaPipe facial, eye, and iris landmarks
- OpenCV.js `warpAffine` plus lighting-robust grayscale preprocessing for canonical eye and face patches
- Native JavaScript PCA with visible mean-feature and principal-component images
- Dense 17-point personalized calibration with fixation selection, blink rejection, balanced samples, and target retry
- Calibration fixation review with selectable iris-feature clusters and isolated target recapture
- Ridge regression, joint input/output PCA, residual outlier rejection, RLS click adaptation, and model ensembling
- Head-pose and eye-rotation features with a translation-aware 3D gaze-ray model
- Rotation-assisted output for improved robustness to moderate head movement
- Homography correction using Hartley-normalized DLT and JavaScript RANSAC
- One-Euro gaze smoothing and signal-loss/reacquisition handling
- Independent five-point validation of the current gaze mapping without fitting a correction from the evaluation samples
- Accuracy in pixels and ray-to-ray visual degrees, robust MAD precision, map stability, FPS benchmarks, and JSON export
- Optional physical screen calibration by matching an on-screen rectangle to an 85.60 mm bank card
- Optional IPD-corrected camera distance estimate; manual viewing distance remains the default
- Local, session-only calibration with no telemetry

## How PCA fits into the gaze tracker

PCA is an important part of the application, but it is not the entire eye-tracking algorithm. The main capability is personalized, browser-based gaze estimation with local calibration and head-pose compensation.

Each captured feature vector contains normalized grayscale image blocks:

| Image block | Dimensions | Values |
|---|---:|---:|
| Left eye | 36 × 20 | 720 |
| Right eye | 36 × 20 | 720 |
| Face | 20 × 24 | 480 |
| **Total** |  | **1,920** |

PCA compresses these correlated image values into a smaller set of learned components. The patch PCA retains the smallest practical component set targeting 97% explained variance, with a 24-component browser performance cap; the model records the achieved variance honestly when the cap is reached. The interface displays the learned mean features, principal-component images, and eigenvalues so the user can inspect the visual variation captured during calibration. A normalized joint input/output PCA model also acts as one gaze predictor alongside ridge regression.

The complete gaze-estimation pipeline is:

1. MediaPipe detects facial, eyelid, eye, and iris landmarks.
2. OpenCV.js aligns grayscale face and eye patches. A deterministic local pipeline then applies p2–p98 winsorization, conservative CLAHE, a 3×3 Gaussian filter, and per-patch z-score normalization. Exposure statistics are diagnostic only: a threshold crossing does not discard the whole gaze frame or force confidence to zero.
3. The app calculates iris position, eyelid opening, head pose, geometry, and 3D eye-ray features.
4. Native JavaScript PCA compresses the image features.
5. Personalized ridge regression and joint PCA estimate gaze. Ridge lambda is chosen from `0.16`, `0.32`, and `0.64` using leave-one-target-out error, and the same selected value initializes recursive click learning and the rotation model. Internal model selection shares an unsupervised patch-PCA basis and previously selected settings across folds; these tuning scores are not independent end-to-end test results.
6. A rotation-assisted model compensates for moderate head movement.
7. A homography maps predictions to normalized screen coordinates.
8. A One-Euro filter stabilizes the in-page gaze cursor.

An accurate one-line description is:

> A privacy-first browser gaze tracker using MediaPipe, OpenCV.js, PCA-compressed eye features, personalized regression, and head-pose compensation.

## Technology

- HTML5, CSS3, and modern JavaScript modules
- [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
- OpenCV.js
- Web Workers and WebAssembly
- Browser-native numerical routines for PCA, ridge regression, RLS, homography fitting, and filtering

MediaPipe Tasks Vision, the Face Landmarker model, OpenCV.js, and the required WebAssembly files are included under `vendor/`, allowing the tracking pipeline to run without a remote inference service.

## Run locally

The app is static, but browser security requires it to be served over HTTP or HTTPS. Opening `index.html` through a `file://` URL will prevent JavaScript modules, Web Workers, WebAssembly, and camera access from loading correctly.

```powershell
npm start
```

Then open:

```text
http://127.0.0.1:8080/
```

Run the numeric regression tests with:

```powershell
npm test
```

This runs numerical regression checks, evaluation-path checks, and a worker smoke test using the bundled OpenCV. The worker test checks textured, dark, and white synthetic frames; it does not test webcam permissions or establish real-world gaze accuracy.

Validation and benchmarks measure the current gaze mapping, including any existing correction map, without fitting a new correction on evaluation targets. Both use the same ray-to-ray angle calculation and physical screen settings. These measurements are taken before temporal cursor smoothing. Use a separate test sequence after calibration and report hardware, viewing distance, lighting, and participant counts when publishing accuracy results.

## Calibration fixation review

After an accepted calibration, the review panel shows the 17 captured fixation groups. Numbers stay at their calibration positions. Small dots show the fitted model’s gaze estimates in normalized screen coordinates. Select a numbered target or choose a target from the menu to inspect its sample count, feature spread, and calibration-fit error. The separate iris spread and trace use the average of the filtered left and right iris coordinates. It is a signal diagnostic, not an IR pupil–reflection plot or an independent accuracy measurement.

Choose **Repeat selected fixation** to collect that target again. The tracker replaces only that target's accepted samples, retains the other targets, and retrains the complete calibration. Cancelled, insufficient, or rejected repeats preserve the previous accepted calibration. A successful repeat requires independent validation again. Review data stays in memory for the page session.

## GitHub Pages

This app is included in the parent repository's static GitHub Pages site:

1. Push the files to the repository's default branch.
2. Open **Settings → Pages** on GitHub.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the default branch and the repository root (`/`).
5. Open the generated HTTPS URL and grant camera permission.

All runtime asset references are relative, so the app can run from a project URL such as:

```text
https://fsuarez16.github.io/browser-gaze-tracking/gazeWebPCA/
```

## Privacy

- Camera frames are processed locally in the browser.
- Frames and normalized eye/face patches are not transmitted.
- The calibration model and PCA images remain in memory for the current page session.
- Only numeric benchmark reports may be stored locally, and they can be deleted from the interface.
- The application contains no telemetry or analytics integration.

## Browser and hardware notes

- Use a current desktop browser with camera, WebAssembly, Web Worker, and ES module support.
- Camera access requires `localhost` or HTTPS.
- Results depend on camera placement, lighting, glasses, screen dimensions, viewing distance, and calibration quality.
- For the most meaningful degree metric, calibrate the physical screen scale with a bank card and enter the measured eye-to-screen distance. If no card scale is available, the UI marks degrees with `~` because they are estimated from the entered diagonal.
- Card scale is kept only in session memory and is invalidated when the monitor dimensions or browser pixel ratio change.
- Recalibration may be required after moving the camera, changing seating position, or significantly changing lighting.

## Limitations

- The gaze cursor operates only inside the web page; browsers cannot move the operating-system pointer.
- The model is calibrated per user and is not a generic pretrained gaze-estimation model.
- Rotation assistance improves moderate head-motion robustness but does not guarantee accurate tracking at extreme or previously unseen poses.
- Browser webcam testing cannot reproduce the precision of dedicated infrared eye-tracking hardware.
- No third-party proprietary eye-tracking binaries, private trained models, private assets, or telemetry are included.

## Project background

This is an independently written browser implementation of a personalized webcam gaze-estimation pipeline. It uses browser-compatible components and original JavaScript numerical routines.

## License

No license has been selected yet. Before publishing, add a `LICENSE` file that reflects how you want others to use the project. MIT is a common choice for permissive open-source distribution; without a license, normal copyright restrictions apply.

