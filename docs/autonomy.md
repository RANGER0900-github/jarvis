# Jarvis 7.1 • Autonomous Intelligence preview

Use the normal microphone or main text box. **Settings → Performance and usage limits → Autonomous planning** switches the new planner on or off. It starts on and inherits your existing permissions. No provider or microphone is enabled by this upgrade.

**Before upgrading**, quit from the system tray and back up the whole `%APPDATA%\Jarvis` directory on this PC. The queue can read 7.0 jobs. Saving a job upgrades its encrypted checkpoint to separate step records. Older builds cannot read upgraded jobs. To roll back, quit, preserve the newer folder separately and restore the pre-upgrade profile on the same Windows account.

## Try these requests

- “Collect three sources about solar panels, summarize them in a table and export it to Excel.”
- “Solar panels ke baare mein teen sources dhoondo, phir table banao aur Excel mein export karo.”
- “Research Paris meanwhile research Rome then compare them and export as PDF.”
- “Plan a workflow: Calculate 12 + 30 then convert 5 kg to grams.”
- In the Jarvis browser, “List form fields.” This reads visible labels, types and required state in the main document. It skips recognized sensitive fields and does not request input values.
- “Watch https://example.org/ daily.” Then “List monitors” and “Stop monitor 1.” Use a stable, public HTTPS page without query parameters or redirects. For a supported shopping comparison, append “and notify me when the price drops.”

## How it works

1. Familiar actions use the existing local handlers. Complex public research can use an expanded dependency graph. A configured chat model can propose exact spans of the objective and their relationships when local planning fails. Jarvis checks coverage, ordering, tool support, model permissions and budgets. It rejects invented arguments, commands or URLs. Only supported literal commands are eligible. Planning uses up to three attempts without the conversation transcript. The public topic can be sent to an allowed provider and search engine.
2. Independent work runs up to the selected concurrency limit. Input, browser, project, messaging and MCP writes use resource locks. The expanded plan has at most 32 actions. A ten-minute cumulative step budget excludes approval waits and counts concurrent steps separately. Resume extends an exhausted time budget. Pause, cancel and revisions use the existing conversation controls. Editing cannot silently replay finished actions.
3. Research checks requested counts of up to ten distinct URLs. Multiple URLs can belong to the same publisher. Reports combine source extracts, renumber citations and pin exports to the saved revision. Offline reports use excerpts. This verifies source presence and the saved output, not the truth of every claim. The comparison table is organized by source and does not infer arbitrary metrics.
4. Windows secure storage protects step records and a rolling journal of 512 transitions per job. A write is marked before dispatch. Missing receipts after a committed action require checking the destination before doing anything else. Only eligible reads can retry automatically. Local project files and exported artifacts remain regular files. Memory stores up to three artifact references per completed episode when enabled.
5. Monitors run in the active project while the app is open, unlocked and idle, outside private or quiet mode. They require background tasks, project tools, research, autonomous planning and persistent storage. Jarvis checks one due monitor per minute. Schedules run every 1–24 hours and stop after 30 days or three consecutive failures. Page alerts compare the title and extracted excerpt. Price alerts require the same verified product and seller, compare listed prices before shipping, and never buy or send anything. A maximum budget filters the initial comparison using known shipping. Store coverage is limited.

## Audit and design decisions

| Area reviewed | Failure to prevent | Change in 7.1 |
| --- | --- | --- |
| Planner and UI | Literal commands swallowed by a compound parser | Keep single exports and media collection on their original routes. Use inline clarification for unsupported plans. |
| Queue and persistence | Rewriting every encrypted step, replaying a write after a crash | Transactional per-step records, operation IDs, bounded event history and explicit uncertain outcomes |
| Browser and Windows | Stale target or unintended disclosure | Refuse changed pages and foreground windows during inspection, filter sensitive field types |
| Memory and artifacts | Mixing unrelated project results | Explicit source IDs and versions, local episode references, no prior conversation in planning requests |
| Permissions and MCP | A text acknowledgement interpreted as proof | Recheck permissions at dispatch and require a structured receipt for autonomous MCP writes |
| Dependencies | Resource exhaustion in a transitive HTML parser dependency | Pin domutils 4.1.2 and exercise parsing in the browser and research tests |

### Architecture references

Reviewed selected modules in temporary checkouts. The implementations here are independent. These are design tradeoffs for Jarvis, not bug reports against those projects.

| Project and revision | Component studied | Application in Jarvis |
| --- | --- | --- |
| [OpenHands SDK](https://github.com/OpenHands/software-agent-sdk/tree/a0ff958f91) · MIT | Local conversation lifecycle | Record transitions separately from the final answer |
| [OpenClaw](https://github.com/openclaw/openclaw/tree/df789ed05b) · MIT | Command lanes and timeouts | Serialize contested resources and bound active work |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent/tree/fa0f875fe4) · MIT | Context compression and routing | Preserve objective, pending steps and artifact identity outside model prose |
| [Browser Use](https://github.com/browser-use/browser-use/tree/9eee74e3a8) · MIT | Observation and action loop | Check the current page again after inspection |
| [Microsoft UFO](https://github.com/microsoft/UFO/tree/eae3c0a8d1) · MIT | Host and app agent separation | Centralize scheduling policy and leave target checks with adapters |
| [Agent-S](https://github.com/simular-ai/Agent-S/tree/efb1977784) · Apache-2.0 | Desktop grounding | Require observable evidence and distinguish uncertain clicks |
| [LangGraph](https://github.com/langchain-ai/langgraph/tree/b792412387) · MIT | Graph loop and checkpoint writes | Validate dependencies and persist changed steps atomically |

## Reproduce checks

Run `npm ci`, `npm test`, `node test/autonomy-benchmark.js` and `npm audit --omit=dev` with Node 24. Windows Actions also tests the main Electron interface, packaging and installation. The benchmark checks 500 generated English/Hinglish plans, 10,000 simulated recoveries and four 40 ms fixture reads. One Linux run measured 0.76 ms planning p95 and 170 ms sequential versus 42 ms parallel. These synthetic measurements exclude real network, model and microphone latency.

The workbook test uses fixture sources with real project saves and Excel generation. Monitor tests advance a simulated clock. Live seller coverage, real messaging, unattended multi-day endurance, physical Windows 10/11 devices, mixed-DPI monitors and arbitrary desktop apps still need hands-on testing. This preview has a bounded tool set. It cannot safely execute every possible request.
