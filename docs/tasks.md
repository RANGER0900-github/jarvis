# Using the main Jarvis assistant

Speak after “Jarvis” or type in **Ask Jarvis anything**. Jarvis recognizes supported actions, runs independent steps in the background and shows progress above the same input. A question or an action such as **Open result** appears there when you need it. You can give another command while a request is running.

![Main Jarvis assistant after creating and exporting a calculator](assistant.png)

## Examples

| Say or type | What happens |
| --- | --- |
| Build a SIP calculator then export as PDF | Jarvis exports the calculator it just created. Open the result from the main screen or say “show my last result.” |
| Research solar panels meanwhile set a timer for five minutes | The timer can start while research runs. It remains set if the research service fails. |
| Open Chrome and find the best price for a wireless keyboard in India, then send the link to Robin on Discord, and at the end close everything | Jarvis opens a clean browser session and checks the contact while researching. It needs a verified offer and a unique contact to send. Cleanup follows successful delivery. |
| Chrome kholo aur camera ka best price dhoondo aur Robin ko Discord par link bhejo aur sab band karo | The same flow with a different product and Roman Hinglish instructions. |
| Research the best price for a desk lamp in India then send the link to Robin on Discord only if the price is under ₹2,500 | Listed price plus known shipping must be strictly below the limit. Taxes and checkout fees may still apply. Jarvis never places an order. |

Use **then** or **phir** for ordered steps and **meanwhile**, **at the same time** or **saath mein** for independent work. “Close everything” closes only unchanged tabs tracked in the request’s isolated browser. Personal windows, other requests and unrelated apps stay open. Save your work before quitting Jarvis.

## Follow up in the same conversation

- If Jarvis asks which product you meant, reply with its name. A short immediate reply applies to the question Jarvis just asked. After 90 seconds or another request, click **Reply** on the question first. When Jarvis offers choices, answer “use the second one,” say the matching name or select an option below the input.
- Ask **“What are you working on?”** or say **“Pause research,” “Resume,” “Cancel the camera task,” “Copy the draft”** or **“Refresh prices.”** If several requests match, use the request counter below the input to cycle between them. You can pause, prioritize or cancel the visible request there.
- **“Don’t send it yet”** or **“Send the link to Alex instead”** pauses an identifiable pending delivery. Review the change before resuming. Jarvis cannot recall a submitted message.
- **Revise** puts the request back in the normal input. Keep completed steps intact. You can also say **“Change that to…”** when only one unfinished request needs revision.
- Say **“Stop all”** or use **Ctrl + Alt + Shift + Esc** to cancel unfinished requests, including paused ones. The global shortcut depends on availability. Cancellation cannot reverse a completed action or stop every in-flight network request.
- Under **Activity → Saved requests on this PC**, you can reopen results, forget an entry, or put a previous request in the main input to reuse it. Existing saved instructions from earlier versions are available here too. Submitting the same instruction again can repeat its side effects. Clear recent activity, exported files and Studio artifacts separately.

### Clarification and approval

Full access can skip a supported action’s approval. Jarvis still asks for missing details such as a duration, export format, product, country, model, offer, source or ambiguous saved contact. Tap a quick reply, choose a dropdown entry and press **Use selection**, or reply by voice or text. In Ask first mode, answering a question leaves the separate one-time approval in place when required. Use **Revise** for instructions Jarvis cannot interpret.

## Personal check-ins

**Settings → Personal check-ins** is off by default. **Preview** asks about a break timer and its buttons perform real actions. You can also say “enable check-ins” or “disable check-ins.” If speech is on, Jarvis reads the invitation. Use the main window or the floating panel, or answer by voice with the microphone enabled. Try “yes,” “baad mein,” or “quiet today.”

- Jarvis checks local system idle time once a minute when enabled. No screenshot, keyboard content or cloud model is needed to decide when to ask. It skips active or waiting requests, locked sessions and tracked video playback. It cannot detect every meeting, game or video in another app.
- After sustained activity Jarvis can offer a five-minute timer. For a recent supported result in Studio it can offer a PDF. Between 1 and 4 AM local time it can suggest sleep and offer silence until 8 AM. This affects only check-ins.
- At most three automatic invitations per local day. **Later** snoozes them for 30 minutes. Otherwise the normal cooldown is two hours. An unanswered invitation expires after 90 seconds. **Quiet today** skips remaining check-ins until midnight. Nothing runs just because an invitation appears.

## Shopping and Discord

1. Give a product name and any important constraints in the request. Jarvis uses a recognized country or currency in the request, a previously selected region, or the Windows locale. If needed, it asks which country to check. Verified comparisons currently cover supported retailers in India, Canada, the US and the UK. Enable browser control or configure Tavily for discovery. An explicit Chrome or Edge step needs that browser installed and browser access enabled.
2. Jarvis compares in-stock product listings from at least two supported domains. It groups offers by product code or normalized product title and checks price and availability again before sharing. If several comparable models remain, the options come from the search results. Sites may withhold structured data, use different product names or require manual verification. No search guarantees the cheapest price anywhere.
3. If a search lacks comparable prices, Jarvis can try public research for a standalone question. It will not send a price recommendation based on that fallback. If shipping is incomplete, select an offer before sharing. Confirm taxes, seller terms, warranties and final costs yourself.
4. To send links, create a bot in the [Discord Developer Portal](https://discord.com/developers/applications). Use a bot you control in a server shared with a consenting recipient. Store the **bot token** in **Connections → Discord messaging**. Never paste a personal account token into Jarvis. Enable cloud services and Discord messaging in Permissions.
5. In Discord, enable Developer Mode under Advanced and use **Copy User ID** on the intended account. Enter the ID and a unique alias, choose **Verify & add**, then check the returned username. Discord can block DMs based on eligibility, privacy and rate limits.
6. The bot sends only the verified URL. Ask first shows the recipient, ID and link. **Full access skips this approval**, including for voice requests. Keep Ask first enabled on shared devices. A missing or ambiguous contact leaves a copyable draft. A receipt means Discord accepted the message. If delivery is uncertain, check Discord before starting a fresh request.

## Limits, privacy and recovery

Execution adapts automatically. Optional controls are under **Settings → Performance and usage limits**.

| Mode | Maximum active steps |
| --- | --- |
| Auto | 1–4 based on CPU count and free memory |
| Eco | 2 |
| Balanced | 3 |
| Performance | 8 |
| Sequential | 1 |

Turning off parallel background jobs also sets the limit to one. Steps that compete for desktop input, browser control or message delivery take turns. Chat requests share a limit of two per service origin, or one for external agents. A research step can fetch up to four public pages concurrently. Work added during an existing single request waits for that request to finish.

Each job has a model-call allowance and estimated token budget. These are planning limits. Provider billing can differ, and a response can cross the estimate. The scheduler works in groups of 32 steps. After 256 steps, resume to extend the budget. Split requests longer than 12,000 characters or 1,024 steps. The planner recognizes supported local commands, link-sharing and simple price limits. It cannot reliably interpret arbitrary conditions, automate every app or guarantee the cheapest price on the web. Unsupported clauses can pause the workflow for clarification. Model replies and page contents cannot add executable steps.

Jarvis stores the instruction, progress, outputs, links and receipts in an encrypted SQLite journal under the Jarvis profile. On Windows the key protection is tied to your Windows account. Contact aliases and bot tokens use the same protection. If secure storage is unavailable, Activity warns you and keeps new tasks only in memory. Regular project files, Studio artifacts and exported documents have their own storage and can contain personal information. Uninstalling can leave profile data behind.

Locking, sleeping or quitting interrupts the queue. Automatic recovery can resume eligible reads, including research using configured services. Pending actions can require **Resume**. Review uncertain outcomes manually. Only transient read failures get up to three attempts. A delivery with an unknown outcome is never automatically resent. Tasks are scoped to their original project. Pause jobs before changing project or routing settings.
