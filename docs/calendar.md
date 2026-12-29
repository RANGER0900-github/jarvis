# Jarvis 8.0 · Calendar and Multi-Artifact Studio

[Watch the silent walkthrough](https://github.com/RANGER0900-github/jarvis/releases/download/v8.0.0/Jarvis-8.0-Calendar.mp4). The recording uses a disposable profile and example events. No cloud credentials are required for local scheduling or event preparation kits.

![Jarvis calendar with sample events](calendar-month.png)

Choose Calendar in Assistant or say “Open my calendar”. Use the arrows, Today, search, category filters and the view selector. Press N for an event. Select a date to see its agenda. Drag a one-time event to another day or hour. Set the duration in minutes. Use Undo for a recent change. For a series you can skip a date or edit one occurrence as a separate event.

| Try this | Result |
| --- | --- |
| 3rd January ko meri 10K marathon hai | Next January 3, all day. Check the displayed year. |
| Kal subah saat baje gym | Tomorrow at 7 AM |
| Har Monday coding class | Weekly class |
| Show event marathon | Find an upcoming event |
| Move marathon 30 minutes later | Move a single timed event |
| Remind me 2 days before marathon | Add a relative alert |
| Find two hours tomorrow | Suggest free starts between 8 AM and 9 PM |
| Schedule my tasks this week | Place up to 50 flexible tasks by priority in free slots over seven days |
| Build a checklist, a timeline and a budget | Create three separate Studio documents. Offline these are starter tables. |
| Import this timetable | Attach a PDF or image first, then review proposed events with a connected media model |

## Make an event useful

![Event details in Jarvis](calendar-event.png)

Add a venue, notes, website links, a preparation checklist, Studio documents, local photos or PDFs. The first image is the cover. Find sources uses the public search terms field and the research permission. Check that the venue, date and organizer match before adding a link. Jarvis does not register you or buy tickets. Save PDF creates an event summary. Create preparation kit saves the brief, checklist and timeline as independent editable artifacts.

![Three related Studio tabs and a reference pane](collection.png)

Open saved projects in Studio to restore tabs. Drag tabs to reorder, pin important ones, rename, compare with a read-only reference and export the open collection as HTML files in a ZIP. Only the selected document runs interactively. Use existing Studio controls for version history and individual exports. Calendar links point to the current document in its original project. Kit contents are snapshots. Recreate a kit after changing the date. Previously saved kits remain available.

## Alerts, permissions and data

* Calendar is personal to this Jarvis profile. Events span projects. Linked artifacts remain in their original project. Calendar is unavailable in private mode. Calendar access and calendar notifications are separate switches in Studio permissions.
* Leave Jarvis running in the tray. Reminders can show Open event, Snooze and Dismiss. Morning briefing and spoken alerts are optional under Calendar → •••. Quiet hours suppress speech. An all-day reminder uses 9 AM in the event time zone. Enter minutes before the event separated by commas, leave blank for none or use auto when creating an event.
* The Windows clock and time zone supply defaults. Event times display in their original zone. A sleeping or powered-off machine cannot alert until it resumes with Jarvis running. Overdue alerts can be grouped. Alert records are claimed before display to prevent repeated deliveries. A crash during that handoff can lose a notification.
* Existing reminder commands and delivery stay with the original utility scheduler. Calendar mirrors them as read-only entries on opening, so older installations keep their original data and avoid duplicate alerts.
* Event bodies, revisions and attachments are sealed locally in calendar.sqlite with a Windows-protected key. Timing metadata remains available to the scheduler. Calendar → Import / Export supports a passphrase-protected .jcal backup. Merge restores missing events and attachments. Keep separate backups of Studio projects and the original reminders. Back up before upgrading.
* Standard .ics export contains plaintext event details. The importer supports single events and common daily, weekly, monthly, yearly and weekday rules. Review the preview. Unsupported rules and overrides can require manual entry. Files, Studio links and custom alert schedules require the native backup. Two-way Google and Outlook synchronization is deferred.
* File extraction, research and model generation depend on configured services and existing permissions. Imported content is untrusted. Review the fields before saving. Use the date editor for phrases Jarvis cannot parse reliably.

## Validation

Run npm test on Node 24. Run node test/calendar-benchmark.js for the full synthetic stress workload. The quick version runs in Windows Actions. The calendar Electron test creates a disposable profile, uses local commands, links three documents, inspects the split view and reopens the saved event after restart. These tests do not establish physical speaker delivery, live provider quality or reliability on every Windows installation.
