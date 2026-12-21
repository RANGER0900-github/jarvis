# Jarvis 6 preview verification

Run `npm test` for standard checks, then `node --test test/stress.js` for the offline stress suite. The latter simulates 100,000 English and Roman Hinglish commands, 1,000,000 scheduled steps, 25,000 interrupted deliveries, 50,000 stale answers, 50,000 provider failures, 365 days of check-ins, 10,000 project memory retrievals, 5,000 link-list changes and 10,000 compacted conversations. It uses synthetic services. Electron tests cover real UI interaction, including the calendar, timer panel, goals, diagnostics and visual brief.

From a prepared source checkout with Electron installed, close other test runs and run `node scripts/endurance.js 60` for a one-minute smoke test. Omit the number for 24 hours. Keep the desktop awake. The script opens a disposable offline profile with speech disabled, repeatedly asks for volume and cancels before applying a value. It reports elapsed seconds and aggregate working set in MiB, which can count shared pages more than once. Inspect the trend and check for renderer errors. A short run cannot establish 24-hour reliability.

Before stable promotion, test on physical Windows 10 22H2 and 11 machines. Check microphone unplug and recovery, wake-word interruptions during playback, sleep and resume, presentations and meeting suppression, multiple monitor scales and normal idle resource usage. Review the full endurance log. Test live delivery only with a consenting recipient. Health checks report microphone status and cannot establish recording quality. App detection is heuristic. If an action lacks confirmation, check the target before retrying.

# Jarvis 4.4 verification

The [conversation tests](../test/conversation.test.js) simulate 1,000 stale or partial replies, 100 concurrent answer submissions and 10,080 minute checks over a synthetic week. They cover ambiguity under Full access and Ask first, cooldowns, quiet hours, English and Roman Hinglish replies. The Electron test also exercises the overlay, timer buttons and export choice. These checks use synthetic inputs and simulated destinations. Actual user interruption preferences and recognition in noisy rooms need field testing.

The [background execution tests](../test/jobs.test.js) cover 1,000 generated English and Roman Hinglish command variations, 5,000 two-step jobs, 1,000 recovery records, 500 permission checks, parallel resource limits, project boundaries and conditional delivery. The load test advances a simulated clock by eight hours. It does not measure an eight-hour real-world session. Tests cover region inference, unrelated interruptions, different kinds of products, disambiguation of variants and resuming the correct step. Retailer responses and Discord calls use fixtures. The isolated browser test runs when a local Chromium executable is available. It checks cleanup with an edited tab and an unrelated tab.

The [Electron test](../test/jobs-electron.test.js) starts with a fresh temporary profile, writes and reads an actual PDF, uses the Assistant input for multistep requests and a plain product-name reply, pauses and resumes requests, restarts, verifies persistence and declines a file write. The Windows workflow runs this test with Windows key storage. The Linux version substitutes a test vault. The [Windows build](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml) also checks installation, executable contents and uninstallation.

**Manual checks remaining** include physical Windows 10 and 11 devices, real microphones, long-running sessions under load, public retailer coverage and a consented Discord bot delivery. A successful test run does not guarantee recognition accuracy or site availability. See the [assistant guide](tasks.md).

# Jarvis 4.1 verification

The [Windows workflow](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml) includes a separate Electron test for interrupted setup, Windows key storage, voice samples, small windows and the compact panel. The test uses a temporary profile, synthetic keys, simulated model responses and a simulated screen lock. Its startup registration call is stubbed. It checks audio decoding and playback events. Physical speakers, microphones, multi-monitor scaling and Windows 10/11 sign-in behavior still require hardware checks.

The new setup unit tests cover model selection, missing credentials, mismatched provider keys, discovery failure, interrupted writes, duplicate submissions, migration, draft recovery, reset and separate voice preferences. The live model lists for Gemini and NVIDIA returned their default model IDs. Gemini TTS generated the eleven setup samples before returning a quota error. Previews use the packaged clips. Live spoken replies still depend on account access and quota.

For version 4.0, see [Studio verification](studio.md#verification). The following is the historical 3.0 baseline.

# Verification for Jarvis 3.0.0

Jarvis targets 64-bit Windows 10 22H2 and Windows 11. The extended test report below covers a Linux cross-build. The [Windows workflow](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml) builds the release downloads separately on a GitHub-hosted Windows runner. It checks the models and installer payload, runs the standard suite and tests silent installation and removal, including whether an unrelated file survives uninstall. Check the run for the release commit. The runner does not cover interactive setup on Windows 10 and 11.

## What ran

The complete automated run recorded **84 passed, zero failed and zero skipped**. The [test report](test-results.txt) lists each check. The host used Node.js 24.22.3, Electron 45.7.0, Chromium 156, Playwright Core 1.58.2 and PowerShell 7.4.19. The automated tests use synthetic data and temporary profiles. [Separate live provider tests](live-tests.md) used temporary keys and synthetic prompts. The production dependency audit reported zero known vulnerabilities at build time.

| Area | Evidence and limits |
| --- | --- |
| Wake and recognition | Sent synthetic English and Hindi speech through the actual worklet, Vosk WASM engine, bundled models and wake grammars. Both produced one wake and partial captions. The Hindi test converted the song request into “YouTube par gaana bajao” with no Devanagari in partial captions. Physical microphones, noise, regional pronunciation and mixed-language names still need testing. |
| Electron application | On a private virtual display the full app started, heard a synthetic wake and time query, showed captions and faded. Declining a note deletion preserved it. The test enforced Gemini setup, configured two NVIDIA keys, previewed speech and loaded a loopback chat model. It checked that declining a display preview did not send a request. It also created a project, a TypeScript file and a memory, changed speech languages while running and resolved the Hindi voice input to a YouTube search. The test stopped before opening a live site. Files, preferences and memories survived restart. The test also loaded and resaved a previous version, declined a routine, selected Fast and checked that follow-up listening activated. |
| Voice and API simulation | The test used a simulated key vault, speech synthesis callbacks and local substitutes for Gemini, NVIDIA and other model responses. Tests covered Charon and Puck payloads, response decoding, 24 kHz WAV playback through the actual browser audio graph, caption timing, retries, cancellation and isolation of credentials. Separate live calls verified both Charon models and two fast chat models. The larger models had timeouts. |
| Auto and project files | Tests exercised routing, shared cooldowns, key rotation, explicit agent approval, memory previews, switches between projects, blocked paths and links, cancelled writes and edits that conflict with another writer. Generated code remained text. Checks covered 1,000 simulated chats, 10,000 routing decisions, local-only memory, interruption events, chained actions, cancellation and reviewed context transfer. |
| Layout | For the 2.0 baseline, checked setup, main screen and connection controls at 730 × 540 and the main interface at 1040 × 752. The integrated test checked an image preview and visible approval control. Reviewed the new studio, memory, code and connection screens in Electron. The separate MP4 uses the app's rendering code, timed sample events and a live Gemini Charon voice sample with the Jarvis room effect. It is an illustration of the interaction. |
| Browser | Real headless Chromium ran local pages shaped like search, video and consent results. Verified navigation, exact link approval, tab choice, page extraction, video controls, a moving media clock, reuse of the original search result IDs, pause timers, changed targets and cancellation. The build network returned HTTP 403 on a live YouTube request. Site selectors, consent flows and actual playback require a live Windows check. |
| Windows controls | PowerShell parsed the desktop helper and compiled its C# bindings. Checked native input size, Unicode through stdin, changed targets, expiration and restricted actions. Exercised the speech script with a substitute synthesizer. Windows PowerShell 5.1, UI Automation, OCR, SAPI and real input injection still require Windows. |
| Connections | Tested chat and Responses payloads, model discovery, redirect rejection, context isolation, approvals and key handling with local services. During the original 1.0 build, separately ran real Codex CLI and Hermes CLI processes and a Hermes Gateway backed by local test responses. Each resumed the same conversation on a second request. The gateway exposed the new session in its list. No personal account or paid cloud endpoint was used. |
| Packaging | Matched the downloaded Windows Electron runtime against the published SHA-256 manifest. The verifier extracted the NSIS payload, checked the 64-bit executable, icon, execution level, Electron fuses and ASAR integrity, and compared every source, UI and asset file in the archive with the project. |
| Windows executable | The 3.0 x64 executable launched under Wine 11 on an isolated desktop with GPU and Chromium sandboxing disabled for this compatibility test only. It accepted the permission selections, returned 132 for “calculate 12 times 11” and opened Workspace with the Routines tab. The 19 portable archive files matched the unpacked build byte for byte. The very top of the custom header was cropped under Wine. This Wine environment could not launch the 32-bit NSIS installer bootstrap. Native app launch, Windows key protection and the interactive setup and uninstall screens still need checks on both target systems. Both Windows downloads are unsigned. |

## How to run the extended checks

After `npm ci`, run `npm test` for the standard suite. The desktop checks use Windows PowerShell automatically on Windows. For another PowerShell executable, set `JARVIS_TEST_PWSH`. The browser fixture suite detects common Chrome or Edge paths or accepts `JARVIS_TEST_CHROMIUM`.

For synthetic voice and application testing, supply FFmpeg with the flite filter, a Chromium executable and a working graphical session. The following PowerShell commands assume the usual Edge location. Update the path for your machine.

```powershell
$env:CHROMIUM_PATH = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$env:JARVIS_TEST_CHROMIUM = $env:CHROMIUM_PATH
$env:JARVIS_VOICE_TEST = '1'
$env:JARVIS_ELECTRON_TEST = '1'
node --test --test-concurrency=1 test/*.test.js
```

The full recorded run additionally set `JARVIS_TEST_HINDI_WAV` to a locally generated 16 kHz mono WAV saying “Jarvis, YouTube par gaana bajao” with 650 ms of leading silence and two seconds of trailing silence. Supply a WAV with this phrase to include the optional Hindi audio test. It is omitted in the standard run. The development-only Hindi microphone fixture uses the [Piper Pratham test voice](https://huggingface.co/rhasspy/piper-voices/blob/main/hi/hi_IN/pratham/medium/MODEL_CARD) by PravalX, whose model card credits AI4Bharat and [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The 3.0 preview uses Gemini Charon with a simulated task and includes no YouTube track. The Piper model is excluded from the app and source ZIP.

The optional `JARVIS_TEST_VIRTUAL_DISPLAY=1` branch takes and declines a real screen preview. Enable it only on an isolated, empty test display. The recorded Linux run used Xvfb and the pinned Electron binary. A second binary can be selected via `JARVIS_ELECTRON_PATH`. The browser fixtures and model servers use loopback or intercept the requests.

Build using `npm run dist`, then `npm run verify`. The latter reads the installer itself. If the development machine has a predownloaded, checksum-verified Windows Electron ZIP, electron-builder also supports supplying it with `--config.electronDist=<absolute-path-to-zip>` after the npm argument separator.

## Acceptance checks for a native Windows release

Run these checks on a clean standard-user account on each supported version before broad distribution.

1. Inspect setup and cancel once. Install for the current user. Check Start, desktop shortcuts and permission changes. Start with every optional permission off. Verify there is no microphone activity and typed commands work.
2. Enable the microphone, allow desktop app access in Windows and wait for readiness. Try wake alone, wake with command, silence, a background conversation, the shortcut, device disconnection, retry, lock and unlock. Confirm no wake while locked. Check local voices, speed, captions, speech cancellation and mute.
3. Close to the tray, reopen, enable startup and sign out and back in. Check the top-center overlay on each display and at 100%, 125% and 150% scaling. Confirm the full header, approval buttons and fade.
4. In an empty Notepad file, read the window, approve short test text and verify no Enter was sent. Cancel an action, change targets before approving another, then try a test screenshot. Check the active display, folder, safe clicks and application focus. Use synthetic content and avoid sensitive windows.
5. Test Edge and Chrome separately. Play a named song on YouTube, choose the next search result by number, pause, resume, seek and change captions. Verify a consent page remains manual and other personal browser windows stay separate.
6. Check a trusted local endpoint before a paid service. Confirm model discovery, a second question, a new chat and disconnect. Test an agent thread only with permission to append to that conversation. Verify Charon in both languages with your key, switch briefly to Windows voice and back, try two NIM keys and check which provider Auto chose in Activity. Confirm declined text and image requests do not reach the server.
7. Quit and reopen with a timer outstanding. Check that it alerts once. Uninstall, verify the shortcuts and startup entry are gone and verify personal data was preserved.

## Technical references

- [Google Gemini speech generation](https://ai.google.dev/gemini-api/docs/speech-generation) documents Charon, voice metadata, the beta Interactions endpoint, automatic language detection and the default 24 kHz mono WAV. [Google rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) explains project-level quotas. [Google pricing](https://ai.google.dev/gemini-api/docs/pricing) describes the free and paid tiers.
- The [NVIDIA public model listing](https://integrate.api.nvidia.com/v1/models) included `nvidia/nemotron-3-ultra-550b-a55b` when checked. [Nemotron 3 Ultra](https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b) is the default for its text reasoning and code capabilities. The list can change and does not guarantee account access.

- [Vosk model catalogue](https://alphacephei.com/vosk/models) lists the small US English model and licensing. [Speech model restoration](../scripts/model.js) pins the upstream download hash.
- [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) documents Windows DPAPI and same-user access. [Electron protocols](https://www.electronjs.org/docs/latest/api/protocol) describes the custom local resource scheme.
- [Playwright browser channels](https://playwright.dev/docs/browsers), [Chrome's profile isolation guidance](https://developer.chrome.com/blog/remote-debugging-port), [Edge supported systems](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-supported-operating-systems) and [Chrome system requirements](https://support.google.com/chrome/a/answer/7100626?hl=en) inform browser selection and the separate profile.
- [Windows OCR](https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr.ocrengine), [Windows Runtime APIs in desktop apps](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/desktop-to-uwp-supported-api), [SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput) and [audio endpoint volume](https://learn.microsoft.com/en-us/windows/win32/api/endpointvolume/nn-endpointvolume-iaudioendpointvolume) describe platform requirements and restrictions. Windows may require package identity for OCR, so the app can use accessible window text when OCR is unavailable.
- [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat), [Ollama compatibility](https://docs.ollama.com/api/openai-compatibility), [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/) and [Hermes API Server](https://hermesagent.com/docs/user-guide/features/api-server) cover the connection formats and agent behavior.

