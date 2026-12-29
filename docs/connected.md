# Jarvis 8.1 development preview

## Try it from the main assistant

- “I have an exhibition tomorrow at 10 am and prepare a checklist, a budget and a timeline.”
- “Move the exhibition to January 10.”
- “Prepare everything for my exhibition.”
- “Schedule a meeting every other Monday at 9 am.”

The preparation kit creates an overview, checklist and timeline. The event editor also offers a kit button. Automatic updates cover generated kit fields. Edited cells take precedence. Open the latest version to review conflicts. Other linked documents are references, so check their contents after moving an event. Disconnecting or deleting events leaves documents in Studio.

Use **Edit** in the tab bar and **Split view** for a second document. Save before switching projects. **Preview** opens the selected document. Mini-app HTML runs in a restricted preview. Edits use optimistic version checks. Studio retains the latest eleven revisions. Text formatting uses Markdown. Offline budgets are templates with empty amounts.

Collections have up to three concurrent creators. After a partial result, say “Resume collection” to complete missing documents in the most recent incomplete group. Saved revisions carry the original request. Previously saved documents remain available when a provider fails.

## Calendar and privacy

Calendar settings offers encrypted backup, merge and recovery of deleted events. Keep the passphrase separately. Active event attachments and eligible linked Studio documents in the current project are included. Select the whole Studio option for other documents in the same project. Enable project tools and select the matching project when restoring documents. Existing documents stay unchanged. The limit is 100 MB. Exported files such as ICS, HTML and CSV are readable outside Jarvis.

Calendar reminders need Jarvis running and unlocked with calendar alerts enabled. Unconfirmed presentations become eligible for retry after a minute. A crash between display and acknowledgement can repeat a notification. Unsupported ICS recurrence rules or alerts may require editing in the source app before import.

## Upgrades and rollback

Before installing, quit from the tray and back up the full Jarvis profile in %APPDATA% with Windows file protection. Studio encrypts document histories on access using a project key protected by Windows. Older versions cannot open migrated histories. To roll back, exit Jarvis, retain a copy of the new profile separately, reinstall the earlier version and restore the matching pre-upgrade profile. Never overwrite a newer profile with an older one while Jarvis is running.

## Validation

Use Node 24 and run npm ci, npm test, node test/calendar-benchmark.js and node test/connected-stress.js. The Windows workflow runs shorter stress passes and exercises the Electron interface with disposable profiles. The full stress checks use parameterized utterances, simulated reminders and weekly recurrence comparisons. They do not measure live microphone or physical desktop notification delivery.

Try “Research public transit in Toronto and create a report and a guide” with research and an eligible chat provider enabled. The source document is saved first. Dependent drafts receive numbered excerpts and retain a link to the source revision. Check the linked pages for accuracy. A citation number check alone cannot establish that a statement is true.

For the longer local storage tests run `node test/connected-storage-stress.js` and `node test/connected-storage-stress.js backup` separately. They use temporary projects, randomized file bytes and a simulated provider. No credentials are needed.

To time month navigation, set both `JARVIS_ELECTRON_TEST=1` and `JARVIS_CALENDAR_BENCH=1`, then run `node --test test/calendar-electron.test.js`. This opt-in benchmark replaces that invocation's editing test. It seeds 100 weekly New York schedules in a disposable profile and records the time to the first populated calendar and 20 month changes. Use a quiet machine and record display and hardware settings alongside the results.
