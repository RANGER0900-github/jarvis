# Jarvis 8.2 · Universal Intelligence preview

Use the usual voice or text input. Enable autonomous planning to try these requests.

- “Research transit meanwhile prepare a guide to cycling.” Explicitly independent work can continue while another branch needs clarification. A final step waits for its dependencies. Global conditions still require review.
- “If the total is below 5000, show my calendar, otherwise calculate 5000-200.” Open a saved two-column table with one Total row and a plain numeric value. A missing, ambiguous or changed value pauses the request. Supported choices include Calendar lookup and creation, calculations, timers and document collections. The conditional parser does not authorize external messages or purchases.
- “Move the exhibition to January 10 and keep my checklist unchanged.”
- “Resume collection.” Jarvis checks pending work in the current project's encrypted Studio storage. A new tracked collection can recover even if the first document failed. Deleting a saved member retires that pending collection. Older untracked collections use the previous document-based recovery method.

## Edit a linked event

Create a kit in Calendar. In Studio open a linked document and choose **Calendar**. Review suggested fields, edit values and tick only the fields to change. Choose **Apply selected**. For a single-day move update both dates. Enter reminder offsets in minutes and use one checklist item per line with [x] for completed items. Reopen **Calendar** in that document to undo the last linked change during this session. A later event or document revision invalidates the action. Use Calendar directly for a recurring series.

Calendar and project permissions are both required. A field selection remains necessary with Full access. Private mode blocks these edits. Calendar changes refresh generated cells while preserving manual edits. Review conflict markers when both sides changed.

## Implementation and validation

Planning starts locally. The optional isolated planning call masks quoted values and numeric tokens. It still sends the surrounding public topic to an eligible configured provider. The host restores the literal spans and revalidates tools and dependencies. Full conversation history stays out of this call.

Month views use a local index, a five-view worker cache and adjacent month prefetch. The agenda pages through 100 results at a time within the requested date range. No calendar database migration is required.

Run `npm test`, `node test/objectives-stress.js`, `node test/autonomy-benchmark.js`, `node test/calendar-benchmark.js` and `node test/connected-storage-stress.js`. Set `JARVIS_ELECTRON_TEST=1` to run `node --test test/calendar-electron.test.js` with a display. Set `JARVIS_CALENDAR_BENCH=1` for the separate navigation benchmark. Synthetic inputs measure regression behavior. They do not establish accuracy on independent human requests.
