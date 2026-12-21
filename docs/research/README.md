# Jarvis 6 research notebook

Baseline [Jarvis 5.0](https://github.com/RANGER0900-github/jarvis/commit/a6c9bc6). Source inspections and synthetic tests have different evidence from physical-device measurements. These are independent JavaScript and PowerShell implementations. No upstream runtime, model or assistant configuration is imported.

## [OpenSky](https://github.com/saadkamal/opensky/tree/5002669de200dae9b1a6c90ec9d8ddf08aa465a3) · MIT

Studied app/complete.js, local-services, control checks and tests for changing fields, early transcription and observed actions. Ran 91 selected upstream tests with a disposable HOME, synthetic inputs and ws. All passed. The first invocation lacked ws, a harness dependency.

OpenSky overlaps transcription with end-of-utterance detection. Its published scroll measurement uses its own hardware and input stack. Jarvis already streams audio into local Vosk and uses bilingual wake and dictation recognizers. Request an early final only for a small set of short local phrases after 320–480 ms of quiet. Never dispatch a partial. Preserve resumed speech if a final is in flight. Evaluate false endpoints in a noisy room before widening that list.

Jarvis previously accepted typing if the requested text already existed in a focused field. Bind the target digest to window and prior value when available. Require a changed value in the same field. For scrolling, read the targeted UI Automation scroll pattern twice in the intended direction. An unsupported scroll control or click remains uncertain. No repeated wheel or mouse events for verification. OpenSky has richer pixel-based verification and cross-platform implementations. Keep Jarvis's Windows-first, local Hinglish, project artifacts and in-conversation question forms.
