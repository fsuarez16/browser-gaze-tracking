# Browser Gaze Tracking

Four experimental browser-based eye trackers, from webcam-based gaze estimation to near-infrared tracking with corneal reflections. The [landing page](./index.html) links to all four demos.

## Choose a tracker

| Demo | Camera | Tracking approach and features | Setup and details |
| --- | --- | --- | --- |
| IR Eye Tracker | Near-IR camera and compatible illuminator | Pupil or iris center relative to the first corneal reflection (P1). Includes 2D and experimental 3D gaze mapping, one- and two-light tracking, independent validation, and diagnostic replay. | [IREyetracker](./IREyetracker/README.md) |
| PCA Gaze Tracker | Webcam | Uses principal component analysis (PCA) of eye images alongside facial landmarks and personal calibration. Includes a calibration fixation review. | [gazeWebPCA](./gazeWebPCA/README.md) |
| Hybrid Gaze Tracker | Webcam | Combines eye and head geometry with personal calibration. Includes heatmaps, scan paths, and session exports. | [hybridEyetracker](./hybridEyetracker/README.md) |
| WebEyeTrack CNN | Webcam | CNN-based gaze estimation with calibration, a gaze heatmap, and session recording. Adapted from [RedForestAI/WebEyeTrack](https://github.com/RedForestAI/WebEyeTrack). | [webEyetrackCNN](./webEyetrackCNN/README.md) |

## Run the collection locally

With Python 3 installed, run this from the repository root:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://localhost:8000) in a desktop browser, choose a demo, and grant camera access when prompted. Serve the pages from localhost or HTTPS so browser camera access works. For project-specific Node.js commands and tests, use the setup links above.

## Calibration and evaluation

Follow the chosen demo's calibration prompts before using its gaze output. For IR Eye Tracker, first check the eye preview for a distinct P1 glint at the center and corners, then calibrate and run independent validation. Use the validation results to judge accuracy and precision on your own camera and lighting setup.

The demos use different tracking approaches and calibration workflows. See each project README for hardware requirements, limitations, and upstream credits.
