# Jarvis 8.3 development previews

Preview builds are available in [GitHub Actions](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml). Back up your profile before installation. Return to an older build using the matching profile backup. Older releases can discard new layout properties on edit.

## Preview 1

- Try “Research tea meanwhile calculate 25+14”. Pause or resume the research branch by name. “Stop only the research” cancels it. A stopped branch holds its dependents. Uncertain external writes still require verification.
- With autonomy on, open a saved two-column table. Try “If the total is below ₹8,000 and duration is at most 3 hours, show my calendar, otherwise calculate 2+3”. Use matching currency codes or symbols. Dates use YYYY-MM-DD. Bare numeric values have no currency. Missing facts hold both outcomes. Only the existing supported local Calendar, utility and collection actions can be selected.
- In a linked Studio document, choose Calendar, select the occurrence or series scope, edit fields, tick changes and apply. Original documents stay with the original series. Select any documents you want copied to a new event. Reopen the same linked document to undo or redo the most recent compatible change. Copies remain in Studio after Undo so they can be recovered on Redo.

## Preview 2

- “Use that budget again” searches the active project and asks which saved revision to use if several match. An active matching document takes priority. Use the same pattern for reports, guides, timelines and checklists.
- In Studio choose **Design** on a report or table. Switch between Document, Dashboard and Slides. Select a layer to edit its properties. Drag to reorder document blocks and grid widgets or position slide elements. Use the corner grip to resize selected widgets, or type dimensions in Properties. Add sections from 30 outline presets. Changes save automatically to the current document as revisions. Done returns to the original view with the design above the source material.
- Try “Make the heading bigger”, “Is heading ko thoda bada karo” or “Apply the Forest theme” on an open saved design. Specify a number when a component appears more than once. Changes are local. These commands support a bounded set of layout changes.
- Slide layouts use editable PowerPoint text and native charts. Bar charts visualize the first 20 numeric entries in column two with labels from column one. Tables in layouts display the first 100 data rows. Export the source table to Excel for all rows.
- In a custom app choose Edit and Run split preview. The isolated app has no Jarvis bridge. To expose colour pickers declare six-digit CSS colours with names such as `--jarvis-accent: #5378fe;`.
- Calendar updates the existing month grid, loads the document picker on demand and assigns identities to saved checklist items. Pending copies are stored encrypted with the Calendar transaction. Reopening Calendar in the original project retries missing copies without overwriting a changed document.

## Release gates still open

This is a partial implementation of the 8.3 roadmap. The editor uses local DOM controls and the existing export stack. Outline presets are starting points. Shared project styling, rich text, full visual editing and broad model-directed patches are still in development. Conditional planning does not cover arbitrary objectives. Recovery of document copies has a dedicated journal, while other side effects still use the existing checkpoints. Recurrence splits and conflict cases need additional testing. There is no claim of final performance certification, independent human evaluation or Windows 10/11 x64 client validation.
