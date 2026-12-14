# Eye-Tracking Demos

A collection of experimental browser-based eye trackers, with a simple landing page linking to each demo.

- **[IR / PCCR Studio](./IREyetracker/):** Measures dark pupil–corneal reflection displacement, with guided calibration, independent validation and session exports. Includes [research](./IREyetracker/RESEARCH.md) and independent review reports. Requires a resolved pupil and stable glint; ordinary webcams may be unsuitable.

- **[PCA Gaze Tracker](./gazeWebPCA/):** Uses PCA image features, facial landmarks, and personal calibration to estimate gaze.
- **[Hybrid Gaze Tracker](./hybridEyetracker/dist/):** Combines eye and head geometry with personal calibration, heatmaps, and session exports.
- **[WebEyeTrack CNN](./webEyetrackCNN/):** A CNN-based demo with calibration, gaze visualization, and session recording, adapted from [RedForestAI/WebEyeTrack](https://github.com/RedForestAI/WebEyeTrack).
