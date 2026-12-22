# Jarvis 7.0.1 • Personal memory

[Watch the 24-second desktop tour](Jarvis-7.0-Memory.mp4)

Open **Workspace → Memory** and enable **Use memory for answers**. New installations start with recall off. **Learning, privacy & backups** contains independent controls for learning, remote chat sharing, chat summaries, retention and the optional multilingual model.

![Memory controls and project decisions](memory.png)

## Upgrading from 7.0.0

Close Jarvis and back up your profile before updating. Version 7.0.1 checks existing records on startup. When it finds a shareable entry matching the sensitive-detail rules, it makes that entry local-only and clears the affected chat checkpoints. It cannot retract data previously sent to a service or change an older backup. Review earlier auto-saves and delete any unwanted records.

When remote sharing is off, a provider handoff omits the previous local model answer. The redacted task objective and user instructions may still be sent. Repeated preferences no longer offer Undo on an existing entry. A stale correction may need to be discarded and entered again if the original was edited or deleted. The lightweight search still has limited vocabulary and can miss broad queries.

## Try it

1. Say “I prefer short answers.” The assistant shows the saved preference and offers Undo.
2. Say “My console budget is 45000.” Ask “PS5 lene ke liye kitna budget rakha tha?” Then ask “Why did you remember that?”
3. Switch projects. Personal preferences follow you. Project budgets stay behind.
4. Say “Actually use French instead.” Review the suggested change and scope. Or edit, pin, restore an earlier revision or forget a specific entry in Workspace.
5. Say “Start private session” and later “End private session”. The mode ends on restart. Learning, saved recall, new chat summaries and task history pause. Explicit file operations, cloud requests, browser activity, timers and third-party services may still leave records.
6. Try “What did we do this week?” for recent saved task milestones. These are compact tool and artifact references, not a complete activity log.

Recognition uses conservative phrase and topic rules. It can miss paraphrases or confuse similar topics. Ambiguous suggestions can remain pending locally. Recognized sensitive details require review and stay local. Detection is imperfect. Keep credentials in Connections. Review answers before relying on them.

## Storage and recovery

The Windows user vault protects a random key for AES-256-GCM encrypted memory and session bodies in memory-v1.sqlite. Record IDs, project/session identifiers, settings and database metadata can remain visible. Search indexes are rebuilt in RAM. Workspace documents, exported files, job receipts and provider retention have separate lifetimes.

Before upgrading, close Jarvis and copy the entire profile to a secure location. First run archives legacy memory files in an encrypted memory-before-v7 file tied to the database key. It imports and checks records before removing those source files. If migration fails, preserve the original files and check vault access and legacy JSON for malformed data or credentials. To roll back, close Jarvis and restore the pre-upgrade profile with its matching app version. The migration archive is for recovery and cannot be imported through the portable backup dialog.

**Backup** exports current saved records across projects including local-only records. It excludes pending suggestions, revision history, chat sessions, credentials, files and the model. Choose a new filename and a unique passphrase of at least 12 characters. The .jrm format uses scrypt and AES-256-GCM. There is no password reset or automatic cloud sync. On another PC, create matching projects first. **Restore** previews the merge and imports missing IDs as local-only. Existing and deleted IDs on that installation take precedence. A separate PC cannot know about deletions made after export. Remove stale backups separately.

History retains up to ten earlier revisions. Deleting a memory clears affected stored chat checkpoints and leaves an ID marker. Chat retention defaults to 30 days since the last checkpoint. Shortening it can immediately remove old sessions. Pinned memories outlive normal expiry.

## Search and chat

Offline search uses FTS5 plus topic groups for English and Roman Hindi. Optional multilingual search downloads pinned, digest-checked Xenova multilingual-e5-small files from Hugging Face. ONNX inference runs locally in a worker over up to 2,000 eligible pinned/recent memories. Private, pending and local-only records stay out of that model. Keyword search continues during indexing or model failure. Broad searches rank up to 250 eligible text matches. A project-specific setting can override a general preference.

Remote memory sharing starts off. Enabling it allows relevant saved facts and stored chat summaries in compatible remote chat requests. Current prompts, live chat turns and authorized redacted task handoffs can still reach configured providers. Treat a loopback proxy as trusted only if you know where it forwards requests.

## Reproduce the checks

Run npm ci with Node 24, then run the following from the repository root.

```sh
node --test test/memory.test.js
node test/memory-benchmark.js --full
```

The Windows workflow also exercises the desktop and a shorter benchmark. The Memory stress checks workflow runs the full benchmark weekly or on demand.

On Linux with Node 24.22.3, AMD EPYC 9V74 and a RAM-backed temporary directory, the lightweight index found the expected result in the top five for 39 of 40 labeled queries among 100,000 synthetic notes and 20 fixtures. “dhoondo kaise” was ambiguous. Import and indexing took about 11 seconds. The 95th percentile across 500 warm unique-ID searches was 0.15 ms. This excludes UI, semantic inference and disk startup. The stress loop packed a repeated 100-message sample 10,000 times and simulated 10,000 each of handoffs, corrections, transaction rollbacks and interrupted job recoveries. These are synthetic tests. They do not measure real power loss or one million independent conversations.
