# Reference analysis workflow — evidence pending
URL: https://youtube.com/watch?v=LHUiTukoQEg
Status on 2026-12-11: watch URL, short URL, search and oEmbed did not expose video content. No verified title, game, audio, frames or internal implementation. Do not guess the reference game.

## Gemini input prompt
Attach the public YouTube URL in a supported Gemini video interface (AI Studio or API; check current model support and quota). Ask:

“Analyse this video as a software reverse-engineering reference. Return a timestamped timeline of gameplay/UI, scene composition, camera movement, typography, colors, roads/lane topology, vehicle behaviour, traffic signals, time controls, edits and scenario feedback. Summarize narration by segment; identify sound effects and music style without reproducing copyrighted audio. Read visible labels, credits, title and version. Identify the game/engine only when supported by a logo, store page, creator statement or official documentation. For every technique separate direct observation, verified external source and hypothesis. Explain plausible geometry, agent behaviour, algorithms, data model, performance approaches and alternatives for a clean-room open-source implementation. Produce `reference_report.md` and a storyboard index with start/end timestamps and frame descriptions; flag uncertainty. Do not infer proprietary source code or exact model equations from appearance. Focus on recreating capabilities with original visuals for Brunei.”

Official docs: https://ai.google.dev/gemini-api/docs/video-understanding ; https://docs.cloud.google.com/gemini/platform/models/capabilities/video-understanding
Use documented public URL input and confirm it actually processes the media; do not pretend a text-only response inspected the video. If not accessible, use an authorized local file. Avoid scraping or circumventing access controls. No paid calls without approval.

## Local inspection (only if legally obtained local file supplied)
```
ffprobe -v error -show_format -show_streams reference.mp4
mkdir -p local_reference/frames
ffmpeg -i reference.mp4 -vf fps=1,scale=640:-2 local_reference/frames/%06d.jpg
ffmpeg -i reference.mp4 -vn -ac 1 -ar 16000 local_reference/audio.wav
```
Extract local frames for private analysis; do not distribute source frames or soundtrack. For long video sample every 5–10 s first, then 1 fps around relevant transitions. Use contact sheets, local Whisper or a licensed service for private notes if permitted; output a paraphrased narrative summary, not full protected transcript. Record media duration, sampling method and timestamp offset. Use a rights-cleared original soundtrack and assets in the product.

## Output schema
Timestamp | observed action | visual details | narration summary | implementation hypothesis | confidence | corroboration URL. Include game identification evidence, UI interaction spec, road geometry spec, traffic behaviour spec, performance spec, feature parity matrix, independent art direction. If blocked, save exact failure and continue clean-room.
