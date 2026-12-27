# Browser control in Jarvis 7.3

Enable browser access in Jarvis. Use the main command box or voice. Start with a harmless site and keep the desired tab visible.

## Choose a browser

**For everyday browsing**, say “Open Edge” or “Open Chrome” as a standalone command. Jarvis opens or focuses its own persistent profile in that installed browser. You can sign in manually there. Chrome and Edge keep separate sessions. The default tries Edge first. Multi-step jobs can use separate windows to keep concurrent tasks apart. For follow-ups on the same form, stay in the main assistant and issue one command at a time.

**For an existing signed-in page**, share one tab with the optional Jarvis Tab Companion.

1. Exit private mode. Say “Pair browser”. Approve if prompted. Jarvis opens the extension folder and copies a single-use code to the clipboard. Keep it private. It expires in two minutes. Clipboard history or sync may retain copies.
2. On first use open `chrome://extensions` or `edge://extensions`. If permitted, enable Developer mode, choose **Load unpacked** and select the **Jarvis Tab Companion** folder Jarvis opened. Only load the copy from Jarvis. After upgrading, pair again and reload the extension on this page. If installation is blocked by policy, use the managed profile.
3. If the code expired, say “Pair browser” again. On a regular HTTP or HTTPS page, click **Jarvis • Share this tab** in Extensions, paste the code and click **Share for 15 minutes**.
4. Try “Check browser connection”, “On shared tab, inspect page” and “On shared tab, read selected text”. Always include **on shared tab** to target your personal page. Unprefixed commands still target the managed browser.
5. Say “Stop sharing tab” when finished. Switching tabs in that window, loading a new document, reloading, locking Jarvis or disabling browser access ends sharing. Reconnect if the service worker stops.

The companion supports reading, inspection, selected text, outlines, scrolling up or down and supported page controls. It does not manage the other tabs in your personal profile. Pairing opens a temporary loopback listener. The extension uses activeTab, scripting and loopback host access. A one-time code is exchanged for an in-memory session bound to the extension origin. Keep other local apps and extensions trustworthy.

## Commands to try

| Goal | Say or type |
| --- | --- |
| Identify controls | Inspect page · Page ke controls dikhao |
| Read | Read page outline · Read selected text |
| Navigate a long form | Scroll to control 4 · Focus page field City |
| Change text | Fill field City with Delhi · City field mein Delhi likho · Clear page field City |
| Set a native option | Choose Canada from Country · Check page checkbox News · Uncheck page checkbox News |
| Use a button | Click button Filters · Filters button dabao |
| Disambiguate | Inspect page, then separately say “Fill control 3 with Paris” |
| Managed browser only | Wait for Applications on this page · List tabs · Duplicate tab · Reopen last closed tab |

Treat everything after “with” as literal field text. Issue the next command separately. Inspect again if the layout changes or the control list expires after 90 seconds. Jarvis lists up to 100 controls, including supported controls inside open shadow roots and same-origin frames. Reopening uses the last URL closed by Jarvis. Unsaved state may be lost.

## What to check yourself

- Jarvis rechecks the target after approval. An approval expires after 60 seconds. A field change, hidden tab or covered target can stop the action. The assistant verifies field state or looks for a button or navigation change. A page change cannot prove that a server saved a request. Check the site before retrying.
- A site can autosave, react to a click or send data as you type. Labels and sensitive-field filters are heuristics. Keep passwords, payment information, verification codes, CAPTCHA, consent, purchases and final submissions manual. Avoid sharing sensitive pages or dictating secrets.
- Custom widgets, closed shadow roots, cross-origin frames, internal browser pages, protected pages and sites requiring trusted physical input can require manual interaction. The companion excludes incognito. This preview targets current desktop Chrome and Edge.
- Test with `node --test test/web-tools.test.js` and set `JARVIS_TEST_CHROMIUM` to the browser executable. For the extension integration test install Playwright Chromium and set `JARVIS_EXTENSION_TEST=1` in a clean test environment. The fixture uses a loopback page and an automated extension popup. Verify the toolbar grant on a real site separately. Windows CI covers packaging and application tests. Check hardware voice input, existing profile policies and actual website behavior on a Windows PC.

## Research and design decisions

- [Chrome's debugging changes since 136](https://developer.chrome.com/blog/remote-debugging-port), [Edge DevTools Protocol](https://learn.microsoft.com/en-us/microsoft-edge/devtools/protocol/) and [Playwright persistent contexts](https://playwright.dev/docs/api/class-browsertype) informed the dedicated profiles and private debugging pipe. This keeps the everyday profile outside browser-wide automation.
- [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) supports a user gesture for one site. Jarvis further limits the grant to one document. [Native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) would require host registration. [Tab groups](https://developer.chrome.com/docs/extensions/reference/api/tabGroups) would expand the scope beyond a single shared page. Both are deferred.
- [Locators](https://playwright.dev/docs/locators), [ARIA snapshots](https://playwright.dev/docs/aria-snapshots) and [frames](https://playwright.dev/docs/frames) informed the role and label inventory. The shared DOM implementation is a subset of browser accessibility semantics. [W3C combobox patterns](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) explain why an arbitrary custom dropdown cannot be treated as a native select.
- [Actionability](https://playwright.dev/docs/actionability) and [input behavior](https://playwright.dev/docs/input) informed visibility, hit testing and state readback. The companion dispatches synthetic events. Sites can ignore these, so an unverified action requires review.
