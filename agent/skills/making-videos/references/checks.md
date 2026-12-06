# Checks on the export

Measure the file the viewer will watch, never the edit plan. Captions once "passed" against the plan while the export lagged, and a frame-rate filter scored the wrong frames, so every script picks frames by index. Get frames for your own eyes with `frames.py` (`--at`, `--around`, `--every`) rather than your own ffmpeg command: ffmpeg 8 dropped `-vsync`.

## One command

Run `scripts/check.sh FINAL.mp4 --timeline T` once per export, and wait for its exit, not for its files. `check.sh --help` names each check, its limit and what it writes, and each script it runs gives its own limits in its `--help`. The limits are the user's rules, and no flag loosens them.

A composed film has no `timeline.json`, so run `check.sh out/final.mp4 --timeline public/voice.json --caption-box 0,930,1920,150`, with the caption band so `sync.py` runs, and `--area` to measure dips on the stage only. Under a music bed, add `--voice public/voice.wav`.

## By eye

No script covers these, so look at full-size frames:

- Each claim against the frame that shows it. Synced captions once narrated dates the UI had not selected yet.
- Redaction from 0:00 on full-resolution frames, and the frame of each OCR hit in `ocr.txt`.
- Text size and how long each screen stays readable for this audience.
- Read the whole transcript once. Reused narration once repeated a line.
- Report the human listening pass as "not measured" and ask the user for one listen. Speech recognition checks words, not how they sound.
