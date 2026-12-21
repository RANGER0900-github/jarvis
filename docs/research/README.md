# Jarvis 6 research notebook

Baseline [Jarvis 5.0](https://github.com/RANGER0900-github/jarvis/commit/a6c9bc6). Source inspections and synthetic tests have different evidence from physical-device measurements. These are independent JavaScript and PowerShell implementations. No upstream runtime, model or assistant configuration is imported.

## [OpenSky](https://github.com/saadkamal/opensky/tree/5002669de200dae9b1a6c90ec9d8ddf08aa465a3) · MIT

Studied app/complete.js, local-services, control checks and tests for changing fields, early transcription and observed actions. Ran 91 selected upstream tests with a disposable HOME, synthetic inputs and ws. All passed. The first invocation lacked ws, a harness dependency.

OpenSky overlaps transcription with end-of-utterance detection. Its published scroll measurement uses its own hardware and input stack. Jarvis already streams audio into local Vosk and uses bilingual wake and dictation recognizers. Request an early final only for a small set of short local phrases after 320–480 ms of quiet. Never dispatch a partial. Preserve resumed speech if a final is in flight. Evaluate false endpoints in a noisy room before widening that list.

Jarvis previously accepted typing if the requested text already existed in a focused field. Bind the target digest to window and prior value when available. Require a changed value in the same field. For scrolling, read the targeted UI Automation scroll pattern twice in the intended direction. An unsupported scroll control or click remains uncertain. No repeated wheel or mouse events for verification. OpenSky has richer pixel-based verification and cross-platform implementations. Keep Jarvis's Windows-first, local Hinglish, project artifacts and in-conversation question forms.

## [Hermes Agent](https://github.com/NousResearch/hermes-agent/tree/7911d1967194b2fa9bfb659c8576000d875231b2) · root MIT notice

Examined session-bound compressor state, checkpoint refusal, cost accounting, record sampling, protected tool pairs and recovery stubs. The context breakdown and stale-tail tests passed with an isolated HOME after restoring omitted sparse-checkout dependencies. Hermes handles rich tool-call transcripts and durable session resumption. Jarvis stores execution receipts separately from chat history. Keeping those records out of model compression preserves verification boundaries.

Estimate bytes before sending and reserve model headroom. At 50% discard duplicate exchanges, at 70%, 85% and 95% retain progressively shorter suffixes of intact pairs. Summarize locally and keep the recent ends of oversized turns. Summary edits, resets and forgetting invalidate recovery snapshots. Existing JSON summaries stay readable. With project summaries enabled, up to three rolling checkpoints per connection in the project Studio SQLite file store six recent filtered messages each. The summary is local plaintext. Starting in 5.9, the desktop uses the OS vault for the recent turn payload on new writes. Older unencrypted checkpoints rotate out after three writes or can be cleared with Forget this conversation. An explicit continuation can reload a matching tail. The assistant does not archive raw screen or media requests. This is bounded recovery, not a permanent full transcript.

19 Hermes tests passed across context breakdown, stale tail, marker formatting, redaction and protected tool pairs. Reviewed upstream reports about compaction ordering (#156992), scrollback (#173365) and prepared summaries (#172204). Keep visible conversation and scheduler state independent of prompt pruning. OpenSky issues #367 and #370 motivated the review of stale microphone callbacks and suspension.

Auto routing retains the original provider for relevant follow-ups when available. On chat failover the eligible destination gets a bounded brief with the objective, latest turn, constraints and conclusion. It cannot access the originating provider history through that request. Basic filters remove common identifiers and reject private intents. This is heuristic filtering. Agent invocations and raw screen material are excluded. Model inventory caches advertised context length and media modalities for the current runtime. An advertisement alone does not authorize media transfer.

## [Browser Use](https://github.com/browser-use/browser-use/tree/68dd14f0b5203a086dac0f50acee6b3322e4bd7f) · MIT

Inspected the 1.0.12 loop, compaction, checkpoint continuation and provider error handling at the 429 recovery commit. It caps obsolete screenshots, budgets retries per inference and separates terminal delivery. Jarvis instead uses narrowly scoped Playwright commands with explicit evidence and does not need to replay screenshot history. Keep a short list bound to the originating tab and verify link identity when results change. Never repeat committed effects on a network retry. Domain-policy issues #5815 and #5879 are reminders to keep public research fetches separate from trusted desktop commands.

58 scripted upstream tests passed for compaction, messages and rate limits with the pinned direct dependencies and disposable browser configuration. One initial test failed when the test runner omitted the project's no-judge fixture. Restoring its normal fixture removed the extra judge request. No live provider or real authenticated browser was used.

| Workflow | Useful upstream behavior | Jarvis specialization | Remaining difference |
|---|---|---|---|
| Voice control | OpenSky overlaps transcription and control checks | Roman Hinglish and separate wake grammar | No live screen sharing |
| Long sessions | Hermes handles typed tool pairs, recovery and explicit elision | Local project summaries and a separate action journal | No full-session transcript archive |
| Browser tasks | Browser Use handles broad Python-driven page interaction | Bounded link selection, YouTube and verified delivery | No arbitrary generated browser scripts |

## 6.0 integration and benchmarks

The 6.0 preview adds relevance selection to the bounded local chat history. For longer conversations it sends the three most recent pairs, up to three relevant older pairs and the project summary if available, subject to available space. Older assistant replies can become marked excerpts. Summaries remain local and extractive. Tool receipts stay separate. Provider handoffs are deliberately limited to conversational API providers. Their brief can include the objective, constraints, latest instruction, conclusion and outstanding question. Job dependencies and receipts stay in Jarvis.

| Same simulated 100-request conversation | 5.0.0 | 6.0.0 |
|---|---:|---:|
| Serialized input message bytes | 1,995,911 | 938,217 |
| Requests carrying the corrected budget, starting with the correction | 99/99 | 99/99 |
| Requests after the eleventh still carrying the old budget | 89 | 0 |

Run `node scripts/context-benchmark.js` with dependencies installed. The optional first argument points at the baseline checkout. Node 24 with the same dependencies was used for both. The measurement covers serialized message arrays, excludes tool execution and uses synthetic repeating responses. The reduction was 53.0% on this workload. Token consumption, long-term recall and user-perceived speed need separate measurement.

### What remains open

- No physical-device latency comparison, Windows desktop endurance certification or general claim of model accuracy. The wake phrase, short-command endpoint, real audio playback and movement readback need field validation.
- Existing public-page research and managed browser commands are the supported action surface. Use explicit user actions for sensitive sites and ordinary sign-in. Deep research can select extra evidence angles. It cannot synthesize arbitrary executable steps.
- Captured checkpoints are bounded, filtered and local. State truth for unfinished tasks is the job journal. A classifier can miss personal information. Review outgoing transfers in Ask first mode. A provider may retain submitted material independently.
- Skill failures count invalid artifact generation. A clean response cannot establish factual correctness. Routine proposals support validated local sequences. They require check-ins and the learning switch and only save when accepted.
- GitHub builds use a Windows runner. The 5.1–5.9 previews had a progress-rendering bug found in the additional Electron test. The integrated 6.0 preview fixes it and observes errors across windows in the workflow test.

## [Monster Dive](https://github.com/WakeupMonster/monster-dive/tree/1f422b026ada610240cffb211e971ed22d8d49c5) · Jarvis 6.1

Reviewed the MIT Swift implementation and Windows skeleton by source inspection. No upstream code was installed or run. The macOS demonstration combines tasks in one turn. In Sources/MonsterDive/Live.swift, toolChain awaits the previous batch, runTools awaits each call, and openedInBatch defers further page openings so the model keeps its place. The code records toolCallCancellation in a trace. That handler does not itself interrupt queued actions. It deduplicates selected successful actions across batches, while allowing intentional repetition within a batch. Macros.swift re-reads visible quantities after changes. These are code observations, not Mac performance measurements.

Jarvis uses independent browser sessions for up to four explicitly parallel branches. Input actions remain serialized. Separate searches can overlap within the configured concurrency limit. A final step waits for every branch. A failed dependency blocks it. Put a send or export next to the result it uses. An ambiguous final delivery across branches needs clarification even in Full access. Cleanup is conservative and can leave pages with forms or embedded frames open. Stop cancels queued cleanup. It cannot undo an action already performed.

Try “Open Chrome and research tea, meanwhile open Edge and research coffee, and finally set a timer for 5 minutes” or “Chrome kholo aur research tea aur saath mein Edge kholo aur research coffee aur akhir mein sab band karo”. Both browsers must be installed. Use Balanced, Performance or Auto with available memory for overlap. This supports existing tools and does not add checkout or Gmail access.

The Windows workflow exercises the scheduler, cancellation, two isolated Chromium instances, and a synthetic offline wake phrase on x64. The English fixture was generated with FFmpeg flite (rms) saying “Jarvis play Yellow by Coldplay on YouTube”. Download Jarvis-screenshots from a run for the offline Electron session. The Windows 11 ARM64 job covers logic only. Neither job certifies physical microphone input or Windows 10.
