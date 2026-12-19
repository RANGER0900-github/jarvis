# Jarvis 4.2 Task Center

Open **Tasks** or say **“Jarvis, show tasks.”** Use **Run task** to start now or **Save workflow** to keep an instruction for later. You can also give a multi-step request on the Assistant screen. Short playback commands and ordinary questions still use their original handlers.

![Jarvis showing a price comparison waiting for a shopping region](tasks.png)

## Try it

| Request | What to expect |
| --- | --- |
| Build a SIP calculator then export as PDF | The PDF comes from the calculator created in this workflow. Expand the finished card to open the artifact or see the file location. |
| Research solar panels meanwhile set a timer for 5 minutes | The timer can start while research runs. A missing research service leaves the timer intact. |
| Open Chrome and research the best PS5 price link, send the best link to my friend Rick Johnson in Discord, and at the end close everything | Jarvis opens a clean browser session and can resolve the contact while researching. The send step needs a verified link and a unique recipient. Cleanup waits for prior steps to succeed. |
| Chrome kholo aur PS5 ka best price dhoondo aur Rick Johnson ko Discord par link bhejo aur sab band karo | The same workflow in Roman Hinglish. Check the recognized name and edition. |
| Research best PS5 price then send the link to Rick on Discord only if the price is under ₹45,000 | The listed price plus known shipping must be strictly below the limit. Taxes and other checkout fees may still apply. No purchase is made. |

Use **then**, **and then** or **phir** for an ordered step. Use **meanwhile**, **in parallel** or **saath mein** to start an independent branch. **Close everything** only closes unchanged, tracked tabs from the task's isolated browser. Personal windows, other jobs, and unrelated apps stay open. Changes made in a tab can prevent cleanup. Save your work before quitting the app.

## Control a running job

- **Pause the PS5 task**, **resume the PS5 task**, **cancel the PS5 task** and **pause research** match a task by text or type. If there are multiple matches, select the card in Tasks.
- **Don't send it yet**, **send the link to Alex instead** or **choose the second offer** pause an identifiable pending delivery. Check the selection, then resume. A message already submitted to Discord cannot be recalled.
- Use the card to prioritize, pause, edit or cancel. Preserve completed steps when editing. A saved workflow can be run as a new task. Running a completed workflow again can repeat its side effects.
- **Stop all** or **Ctrl + Alt + Shift + Esc** stops active work and cancels unfinished tasks, including paused ones. Saved workflows remain. The global shortcut depends on availability. Stopping cannot reverse a completed action or cancel every in-flight network request.
- Task records and Activity are separate. Delete a record in Tasks when you no longer need it. Delete generated files and Studio artifacts separately.

## Shopping and Discord

1. Under **Tasks → Connections & limits**, set the shopping region and preferred PS5 edition. The supported markets are India, Canada, the US and the UK. Enable browser control or configure Tavily for search. An explicit Chrome or Edge step needs that browser installed and browser access enabled.
2. Jarvis looks for in-stock Product and Offer metadata from at least two supported retailer domains. It rejects ambiguous pages, mismatched currencies and incompatible editions. It compares available listings, with shipping when all sources supply it. Prices only represent the matching stores checked. Taxes, warranties, marketplace sellers, coupon codes, shipping to your address and checkout totals need your review.
3. If shipping is incomplete, select an offer before sharing. Use **Refresh prices** after stock or price changes. For other research with multiple sources, choose the source to share. Sites may withhold data or require manual verification. You can include direct public retailer URLs in the research clause.
4. For messaging, create a bot in the [Discord Developer Portal](https://discord.com/developers/applications). Use a bot you control in a server you share with a consenting recipient. Store the **bot token** in Connections & limits. Never paste a personal account token into Jarvis. Enable cloud services and Discord messaging in Permissions.
5. In Discord, enable Developer Mode under Advanced and use **Copy User ID** on the intended account. Enter the ID and a unique alias, choose **Verify & add**, then check the returned username. Discord can block DMs based on eligibility, privacy and rate limits.
6. The bot sends just the verified URL. Ask first shows the recipient, ID and link. **Full access skips this approval** and applies to voice requests too. A nearby speaker could trigger delivery. Keep Ask first enabled on shared devices. A missing or ambiguous contact leaves a copyable draft. A receipt means Discord accepted the message. It does not prove the recipient saw it. If delivery is uncertain, check Discord before starting a fresh task.

## Limits, privacy and recovery

| Mode | Maximum active steps |
| --- | --- |
| Auto | 1–4 based on CPU count and free memory |
| Eco | 2 |
| Balanced | 3 |
| Performance | 8 |
| Sequential | 1 |

Turning off parallel background jobs also sets the limit to one. Steps that compete for desktop input, browser control or message delivery take turns. Chat requests share a limit of two per service origin, or one for external agents. A research step can fetch up to four public pages concurrently. Work added during an existing single request waits for that request to finish.

Each job has a model-call allowance and estimated token budget. These are planning limits. Provider billing can differ, and a response can cross the estimate. The scheduler works in groups of 32 steps. After 256 steps, resume to extend the budget. Split requests longer than 12,000 characters or 1,024 steps. The planner recognizes supported local commands, link-sharing and simple price limits. It cannot reliably interpret arbitrary conditions, automate every app or guarantee the cheapest price on the web. Unsupported clauses can pause the workflow for clarification. Model replies and page contents cannot add executable steps.

Task Center stores the instruction, progress, outputs, links and receipts in an encrypted SQLite journal under the Jarvis profile. On Windows the key protection is tied to your Windows account. Contact aliases and bot tokens use the same protection. If secure storage is unavailable, Task Center warns you and keeps new tasks only in memory. Regular project files, Studio artifacts and exported documents have their own storage and can contain personal information. Uninstalling can leave profile data behind.

Locking, sleeping or quitting interrupts the queue. Automatic recovery can resume eligible reads, including research using configured services. Pending actions can require **Resume**. Review uncertain outcomes manually. Only transient read failures get up to three attempts. A delivery with an unknown outcome is never automatically resent. Tasks are scoped to their original project. Pause jobs before changing project or routing settings.
