# Windows apps in Jarvis 7.2

Use the main Jarvis box or the wake word. Enable **Windows control** under Permissions. File Explorer inventories also require file access. Windows app names and controls are resolved locally on demand. No additional cloud key or plug-in is needed for these commands.

| Goal | Try saying |
| --- | --- |
| Find installed apps | “Show installed apps” |
| Open by registered name | “Open Visual Studio Code” or “Excel kholo” |
| Write one line in Notepad | “Open Notepad and write Hello Jaya” |
| Dictate to the active Notepad | “Notepad mein meeting kal hai likho” |
| Browse a known folder | “Open Downloads then list files” |
| Filter a folder by filename | “Search this folder for invoices” |
| Select a visible Explorer entry | “Select file report.pdf” |
| Find and focus a window | “List open windows” then “Switch to Notepad” |
| Discover controls and examples | “What can you do in this app?” or “App ke controls dikhao” |
| Move within the active app | “Focus field Search”, “Select tab Home” or “Expand menu File” |
| Change a checkbox | “Check checkbox Wrap text” or “Disable Wrap text in this app” |

Use the exact name shown by Windows. If several windows share the same app, use a unique window title. Switch once before giving commands for a different app. Folder filtering reads the current folder only and matches part of a display name. It does not search file contents or change the Explorer view.

## What Jarvis checks

- Built-in shortcuts still work. Additional apps come from the Windows Shell AppsFolder. A spoken name is never passed to a shell as executable code. Jarvis checks the foreground executable or application ID after a registered launch. Unverifiable launches can still open a window and pause the workflow. Check before trying again.
- Ask first reviews registered launches, switching and control changes. Full access skips Jarvis prompts. Both modes check target identities, reject ambiguous controls and respect disabled categories. A changed window or expired approval stops the action.
- Jarvis reads visible, enabled accessibility labels and supported control types. Suggestions use those labels as text. Jarvis checks the focus, selected state, expansion or checkbox state after an action. A generic click may still need visual confirmation. Screen contents and window titles can be private. Use private mode when appropriate.
- Notepad dictation uses the active caret, including a previously open document. It does not create a fresh document, submit text or save automatically. Use a blank document for new text. Each line is limited to 120 printable characters.
- The displayed inventory is bounded to 120 entries and 100 controls. Apps outside the displayed list may still launch by exact name. Some app names with punctuation, portable programs, multiple Explorer tabs, elevated windows, protected fields, custom canvases, games and remote desktops may be unavailable. Some apps expose only part of their interface. Terminal automation is excluded.
