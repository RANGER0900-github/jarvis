# Jarvis 7.5 · Self-verification and recovery

Use the main conversation or the compact panel. Start with “Set volume to 35 percent”, then “Undo volume”. Undo is available for the last direct absolute volume or brightness change for five minutes, in the same project, with the same device and level. Sleep, lock, private sessions and device changes can invalidate it. Jarvis cannot undo an external delivery.

* “Why did that fail?” gives a local diagnosis and a next step. The classification uses error patterns and can be wrong.
* “Show evidence” lists the latest applicable job’s checks in this project. “Check again” inspects a single interrupted job step. Choose the step in the conversation if there is more than one. Skip is restricted to uncommitted leaf steps.
* “Dismiss interrupted actions” clears unresolved direct-action reminders for the project. It leaves queued work alone. “Clear recovery history” clears method statistics.
* For a pending delivery, check the destination before asking for another send. Discord lookup reads up to 50 recent messages in the original DM on explicit request. Missing nonce, changed recipient, different author or different content leaves the action unresolved.

## How decisions work

The router and job planner resolve allowed tools and targets. The adapter observes the relevant state when available. A consequential operation records its intent before execution. The adapter returns evidence or an explicit intermediate state. Verification uses the scope of that evidence. A running scan is pending. A server acknowledgement confirms acceptance only. An ambiguous write stops. Read-only reconciliation may recognize an already applied change. Eligible transient reads use bounded retries. A permission refusal, changed target or cancellation stops recovery. Existing access controls still apply in Full access.

Normal direct desktop, browser and local utility changes use the job database's sealed action journal when available. Queued work uses its existing journal. Private sessions forgo durable recovery. Journal entries store the operation, project, time and applicable state predicates, with hashed device identities. They exclude screenshot pixels and typed form values. Other task records retain their own encrypted context. Method counters are local, limited to 256 keys and keyed by software and OS version, tool and method. With memory enabled, repeated Settings heading failures can shorten the wait before OCR.

## Capability audit and verification limits

| Surface | Check and remaining boundary |
| --- | --- |
| Main assistant, voice, setup | Wake grammar, captions, cancellation, setup persistence and sample playback have automated coverage. Hearing the correct sound through a physical speaker requires a listener. |
| Jobs, parallel tasks, interruptions | Resource locks, step dependencies, commit markers and encrypted checkpoints protect queued work. A committed action without evidence stays uncertain. Local cancellation cannot recall a request already sent. |
| Windows apps, Explorer, input | Check foreground identity, folder or control state where exposed. Some apps lack UI Automation controls. Manual follow-up remains necessary for opaque clicks. |
| Settings, audio, brightness, networking | Prefer native state and identity checks. A changed default output or display invalidates a saved level. Device availability varies with drivers and OS policy. |
| Screen and vision | Local Settings verification uses a foreground SystemSettings process and a single bounded heading. OCR requires a matching language pack. Optional Settings image verification is off initially. A cloud hint can request human confirmation only. It cannot authorize the next action. |
| Defender | Track the scan ID and terminal event. A start event cannot release dependent steps. Expired or missing records require local review. Completion alone says nothing about malware findings. |
| Managed browser, companion, YouTube | Check URL and visible content, control or media state. Fall back to body text on an empty article. External redirects, login, CAPTCHA and edited tabs may require the user. Playback evidence does not prove audible output. |
| Public research, prices, downloads | Revalidate selected links before delivery and compare saved bytes. A reachable page cannot establish factual truth, stock or the best price worldwide. |
| Discord, MCP, agents | Match send receipts or reconcile an exact Discord message. MCP receipts establish server acceptance. Arbitrary downstream effects and external CLI agent activity require independent inspection. |
| Artifacts, PDFs, Excel, PowerPoint | Check saved revision and bytes. Reopen generated PDF text or Office ZIP entries, check title or header and retry invalid generation once before saving. This cannot establish visual fidelity, correct formulas or report accuracy. |
| Files, code, memory, notes | Existing write checks, selected syntax checks and revision references help establish persistence. Syntax checks do not establish program correctness. A retrieved memory may be outdated. |
| Timers, routines, monitoring | Persisted timer evidence replaces matching the words “Timer set”. A registered deadline cannot guarantee a future alert while the PC is off. |
| Model routing, answers, skills | Existing provider cooldowns and permission gates remain. Generated prose, imported instructions and model self-assessment cannot certify an external action. |

## Reproduce

Use Node 24, run npm ci, npm test, node test/autonomy-benchmark.js and node test/recovery-benchmark.js. The recovery benchmark gates 10,000 simulated commands, 2,000 readback recoveries, 1,000 device mismatches, 1,000 interruptions and 1,000 multi-step jobs. The p95 gates of 100 ms for execution and 500 ms for interruption cover the synthetic adapter path only. The process-exit test exercises real SQLite with a test codec. Windows CI separately tests protected storage, a disposable WinForms application, Chromium, offline voice, Electron, packaging and silent install/uninstall. Windows 11 ARM64 runs a logic subset.

Before relying on a particular Windows 10 or 11 PC, test a changed audio endpoint during undo, Bluetooth reconnection, a local brightness change, a Defender scan and a localized Settings heading. Revoke access mid-command and confirm that no additional action runs. Live provider quotas, physical devices and third-party services are outside the simulated guarantees.

## Design references

Independent implementation. No external agent code was imported. These links pin the source areas used for comparison.

* [browser-use/browser-use](https://github.com/browser-use/browser-use/blob/fb2d8d0d31b2ad1203c291c9f304a53e833d360f/browser_use/agent/service.py) — Capture state around a browser step. Jarvis checks the landing document and rejects changed pages.
* [OpenHands/software-agent-sdk](https://github.com/OpenHands/software-agent-sdk/blob/de083aaac0ffa744f25bca5ff09adcd10b892a57/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py) — Keep a durable record of work in progress. Jarvis separates intent from a confirmed result.
* [langchain-ai/langgraph](https://github.com/langchain-ai/langgraph/blob/b792412387b682fae4e5468f39e197d6bafccd52/libs/langgraph/langgraph/pregel/_retry.py) — Apply retry policy per operation. Jarvis restricts retries to eligible reads.
* [microsoft/UFO](https://github.com/microsoft/UFO/blob/eae3c0a8d168c47cb10df0652e293e092eda1078/ufo/agents/processors/app_agent_processor.py) — Bind Windows actions to UI controls and check the observed state.
* [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent/blob/d9f99b0875aa27a4e6ca120a87840432f18ec2c9/agent/context_compressor.py) — Keep compact summaries. Jarvis preserves revision identifiers independently from prose.
* [simular-ai/Agent-S](https://github.com/simular-ai/Agent-S/blob/2398522ca3d4f321da241a9f67781d63587283b1/gui_agents/s3/agents/agent_s.py) — Use visual feedback for desktop work. Jarvis narrows automatic verification to the Settings heading.
* [openclaw/openclaw](https://github.com/openclaw/openclaw/blob/339194ce5656033b859114a91a50c2d32dcfe9c8/src/process/command-queue.ts) — Serialize competing resources. Jarvis retains queue locks and cancellation checks.
