# Jarvis for Windows

**[Jarvis 8.3 · Creative Intelligence and Visual Studio](docs/preview83.md)** · Preview 2

**[Jarvis 8.2 · Universal Intelligence](docs/objectives.md)** · Development preview

**[Jarvis 8.1 · Connected Calendar and Studio](docs/connected.md)**

**[Jarvis 8.0 · Calendar and Multi-Artifact Studio](docs/calendar.md)** · [Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v8.0.0) · [Watch the demo](https://github.com/RANGER0900-github/jarvis/releases/download/v8.0.0/Jarvis-8.0-Calendar.mp4)

**[Jarvis 7.5 · Self-verification and recovery](docs/recovery.md)** · [Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v7.5.0)

**[Jarvis 7.4 · Windows Intelligence](docs/windows-settings.md)** · [Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v7.4.0)

**[Jarvis 7.3 · Browser control](docs/browser.md)** · [Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v7.3.0)

**[Jarvis 7.2 · Windows apps and controls](docs/windows-apps.md)** · [Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v7.2.0)

**[Jarvis 7.1 · Autonomous Intelligence preview](docs/autonomy.md)** · [Windows downloads](https://github.com/RANGER0900-github/jarvis/releases/tag/v7.1.0)

**[Jarvis 7.0.1 · Personal memory](docs/memory.md)** · [Watch the desktop tour](docs/Jarvis-7.0-Memory.mp4)

**[6.4 source preview · Connect MCP tools](docs/mcp.md)** · [Windows builds and screenshots](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml)

**[Jarvis 6.0 Windows preview](https://github.com/RANGER0900-github/jarvis/releases/tag/v6.0.0)** · [Research and benchmarks](docs/research/README.md) · [Try the new commands and see screenshots](docs/roadmap.md) · [Testing and limitations](docs/verification.md)

Back up your profile before testing 7.0. Older 5.1–5.9 builds can miss progress updates. Try “List controls”, “Read tables”, “Make a presentation about wind power”, “Export as Excel” or “Check in less often”. Choose a previous version in Studio to compare revisions without changing the current artifact. The optional sequence learner is under Personal check-ins.

The preview adds inline questions, guided planning, research corrections, local goals, optional activity awareness and voice interruption. Use the main assistant for all requests. Activity awareness only learns transitions between Calculator, File Explorer, Paint, Notepad, Clock, Windows Settings and Snipping Tool. Automatic routines need Full access and a separate choice for each app pair. Check-ins and routine learning start off.

## Stable release 4.4.0

A desktop assistant with offline English and Hinglish recognition, live Roman captions, a voice-reactive orb and a compact desktop panel. The target is 64-bit Windows 10 22H2 or Windows 11 on an Intel or AMD PC. This is an unsigned build. See [verification and known limits](docs/verification.md) for what has been tested.

[Download the Windows installer](https://github.com/RANGER0900-github/jarvis/releases/download/v4.4.0/Jarvis-Setup-4.4.0-x64.exe) · [Portable ZIP](https://github.com/RANGER0900-github/jarvis/releases/download/v4.4.0/Jarvis-4.4.0-Windows-x64.zip) · [Studio 4.0 video](https://github.com/RANGER0900-github/jarvis/releases/download/v4.4.0/Jarvis-4.0-Preview.mp4) · [Release files and checksums](https://github.com/RANGER0900-github/jarvis/releases/tag/v4.4.0)

**First launch requires internet access, a [Gemini API key](https://aistudio.google.com/apikey) and a second provider.** NVIDIA NIM is preselected. Choose Ollama or LM Studio to use a local chat model without a second cloud key. Check your provider’s pricing and limits.

![Jarvis 4.1 voice setup](docs/setup.png)

## Two-way conversations

Ask **“Set a timer”** to try quick replies. Say **“Build a SIP calculator then export it”** to pick a format. Full access still asks for missing details. Use **Reply** to return to a question after an interruption.

Under **Settings → Personal check-ins**, try **Preview** or enable occasional break suggestions, late-night check-ins and PDF offers. Check-ins start disabled and use local idle time and recent Jarvis results. See [conversation controls](docs/tasks.md#personal-check-ins).

## One place to ask

Say **“Research solar panels meanwhile set a timer for five minutes”** or **“Build a SIP calculator then export as PDF.”** Jarvis organizes the steps automatically and shows progress and follow-up questions right on the Assistant screen. Ask **“What are you working on?”**, change a request or stop it there.

Product searches use the details you give and available listings. Discord bot setup lives in **Connections**. [See more voice examples and supported actions](docs/tasks.md).

![Jarvis after completing a request](docs/assistant.png)

## Jarvis Studio

![Jarvis Studio with the Canara Bank comparison](docs/studio.png)

Try **“Canara Bank SIP calculator banao”**. The calculator runs locally and can retrieve the bank’s official recurring deposit terms and published interest rates. Ask **“Monthly investment 10000 kar do”**, then **“Ab iska PDF bana do”**. Use **Assistant → Studio → Artifacts** to search, reopen and export your work. [Read the complete Studio guide and verification notes](docs/studio.md).

**Ask first** is the default. The shield on Assistant opens Permissions. **Full access** stays enabled across restarts, including voice commands. It enables all task categories and skips Jarvis task approvals. A nearby voice can trigger file writes, desktop actions or sharing with connected services. Microphone and Windows startup choices stay unchanged. Choose Custom to control individual categories. The approval descriptions below apply to Ask first and Custom.

## Get started

**Upgrading from an earlier version?** Quit Jarvis from the Windows notification area and back up any important data in `%APPDATA%\Jarvis` before installing. Version 4.3 uses the same profile folder. Existing profiles with both connections go straight to the dashboard and retain their voice for both languages. Other profiles complete the new setup once. Prior permission choices carry over. You can disconnect a provider later in Connections.

1. Run **Jarvis-Setup-4.4.0-x64.exe** and review the installation prompt. The installer includes the app, runtime, fonts and offline English and Hindi speech models. It installs for your Windows account. The alternative **Jarvis-4.4.0-Windows-x64.zip** works by extracting the entire folder and running **Jarvis.exe** from it. Keep the other files beside it.
2. Paste a key from **Create Gemini key**. Choose **Check key & continue** to check the model list. Blank replacement fields keep a saved key. A new key replaces the set for that provider.
3. Choose a second provider. Use [NVIDIA NIM](https://build.nvidia.com/settings/api-keys) or start your local server with a downloaded model and choose **Sync models**. For Codex and Hermes, install and sign in to the CLI first. Jarvis checks for the executable. For custom servers and Hermes Gateway, you can enter a model ID manually. The provider you select becomes your chat connection. Model listings and CLI detection do not guarantee generation access.
4. Preview **English** and **Hindi · Hinglish** independently. Both default to Charon. Six English clips and five Hinglish clips play locally without API usage. They were generated with Gemini TTS. The language button switches between your saved choices. All eight voices are available in **Settings → Voice studio**. If you turn off Gemini speech, Windows handles playback.
5. Review microphone, browser, desktop, startup and compact panel switches. Choose **Start Jarvis**. You can turn every switch off and still type commands. If you exit setup, Jarvis resumes the last saved step on relaunch. Keys are saved only after you continue. **Start over** clears the draft and preserves existing projects and connections.
6. With the microphone enabled, wait for **Wake word on**. Say “Jarvis, play Yellow by Coldplay on YouTube.” The panel expands for tasks, approvals and captions. Complete any site sign-in or consent prompts yourself.
7. Close or minimize the dashboard to show the small panel at the top center of the screen. Click its arrow or press **Ctrl + Alt + Shift + ↓** to reopen the dashboard. The **×** on the idle panel switches to tray only. Restore it from the tray menu or Settings. The tray icon also opens the dashboard if the keyboard shortcut is unavailable. Right-click the icon to quit.

![Compact panel with dashboard arrow](docs/compact.png)

The installer and executable are unsigned. Windows may show a publisher warning. Check the file you received against the supplied SHA-256 list, and use your normal software trust policy. From the download directory, PowerShell can show the hash with `Get-FileHash .\Jarvis-Setup-4.4.0-x64.exe -Algorithm SHA256`. A matching checksum checks file integrity. It does not authenticate the publisher.

## What to try first

1. Select Hinglish. Try “Jarvis, YouTube par Kesariya bajao aur volume 30 percent kar do”. The second step adjusts the player. Turn off **Quiet playback controls** for spoken music responses. “Nahi, doosra wala bajao” selects the second recent result. Choices expire after five minutes. Search again if the tab changes.
2. Say “Jarvis, das minute baad rok dena” or “Jarvis, pause it in ten minutes”. One sleep timer targets one video in one tab. A new one replaces it. “Cancel sleep timer”, locking, changing projects, disabling browser access or quitting clears it. Regular timers are separate.
3. Try “Kal subah nau baje meeting yaad dilana”, “Meri private meeting ka note bana do”, “Is screen pe kya problem hai?” or “Save that summary as research.md”. Review the screen preview before sending.
4. Under **Workspace → Routines**, try the Focus template. Edit the steps and save. Say “Jarvis, run routine Focus” to review the complete plan. Use one supported app launch, website, music command, volume control or timer per line. Up to five steps can run in order. The overlay reports progress. Stopping leaves completed actions in place. The original playback shortcut supports up to three music, volume and timer commands. Give longer requests directly to Jarvis.
5. Enable **Settings → Follow-up listening** for about eight seconds of listening after eligible spoken requests. Nearby voices or media may trigger playback controls or timers. Other actions can require approval. Try **Interrupt by voice** and say “Jarvis stop” in English or “Jarvis bas” in Hinglish. Echo and accent can affect it. Ctrl + Shift + Space also cancels. These two options start off.
6. **Short spoken answers** reads the first few lines of longer replies. Activity keeps the longer answer.

## Hinglish voice and captions

Select **Hinglish** during setup or click the language button at the top of Assistant. Wait for **Wake word on** after switching. Speak Hindi with English names and words. Captions appear in Roman letters, such as “YouTube par gaana bajao”. English and Hindi speech recognition models are bundled. Switching changes the active recognition model. For an all-English request, select English.

Try “Jarvis, YouTube par Arijit Singh ka gaana bajao”, “Paanch minute ka timer lagao”, “Meri screen padho”, “Abhi kitne baje hain” or “Yaad rakho ki mera naam Sam hai”. A generic song request searches for Hindi songs. Built-in commands cover common actions. Other questions can go to your chosen model. Spelling, names, mixed-language phrases and accents can be imperfect. You can type a correction in Roman letters.

### Connect Charon

1. Create or select a key in [Google AI Studio](https://aistudio.google.com/apikey). Keep it private. In Jarvis choose **Connections → Gemini**, enter the key in the masked field and choose **Save and use**. Keep the Charon option selected to enable Gemini speech. You can change that choice later. Save stores the key on this PC. Preview checks whether speech works with the key.
2. Under **Settings → Voice studio** select Hinglish, **Gemini · cloud**, **Charon** and **Calm**. Press **Preview**. Pick **Flash-Lite** for lower latency or **Flash** for higher quality. Other voices include Kore, Orus, Puck, Zephyr, Aoede, Fenrir and Leda.
3. Adjust delivery or add a direction like “Warm and composed, with clear pauses before numbers.” The voice engine accepts inline cues such as `<sigh>`, `<short pause>` and `<laugh>` when present in the reply. Captions hide those cues. **Room effect** blends in a high-pass filter, a small clarity boost, compression and a short room response. Zero bypasses processing.

Charon is a hosted Google voice. Jarvis sends eligible reply text and voice directions to Google over HTTPS and plays the returned 24 kHz mono WAV locally. The speech engine detects language from text. Jarvis requests natural Indian pronunciation in the voice direction. Cloud captions use phrase length and quiet intervals to estimate timing. If Gemini is unavailable or throttled, Jarvis uses a local Windows voice when possible. Its accent and timing may differ. The **Windows · local** setting disables Gemini speech. To keep both chat and speech local, also select **On device** or a trusted local server.

The Gemini key is required to set up other model APIs and to enable Auto. Standalone CLI agents and built-in commands remain usable without one. Keep in mind that Google may limit access, region, billing or quota. Check [current pricing](https://ai.google.dev/gemini-api/docs/pricing) and [project limits](https://ai.google.dev/gemini-api/docs/rate-limits). A saved key alone does not verify account access or guarantee free requests.

## Auto mode and NVIDIA NIM

Set up Gemini first. Use **Connections → Test chat** on a saved API model while idle. This sends one isolated arithmetic prompt, may consume quota and times out after 35 seconds. Test Charon separately using Voice studio. No keys are bundled. See [live test results](docs/live-tests.md).

With Auto enabled, select **Settings → Routing strategy**.

| Strategy | Behavior |
| --- | --- |
| Balanced | Default. Weigh task type, recent latency, usage, failures and cooldowns. |
| Fast | Recommended for short chats. Automatic Gemini and NVIDIA chat use Gemini 3.1 Flash-Lite and Nemotron 3.5 Lightning with a 30-second limit per API. Explicit requests and code file generation retain the configured model. |
| Power | Favor reasoning models and allow longer chat calls. |
| Local chat only | Use loopback chat servers and Windows speech. Remote chat and external agents are blocked. Browser actions, setup and model discovery can reach external services. Local servers may forward prompts under their own policies. |

Auto recognizes common follow-ups for up to 15 minutes. If the prior service is unavailable, Jarvis can offer a preview of a short exchange for another provider. Decline to stop. **New chat** in Auto clears local chat histories and detaches sessions across connections. It cannot erase a provider's own copy.


Open **Connections → NVIDIA NIM** after setting up Gemini. Enter your NVIDIA key. Choose **Add another key** for additional keys. **Sync models** retrieves the common model list for those keys. The default text model is **Nemotron 3 Ultra** (`nvidia/nemotron-3-ultra-550b-a55b`). Pick another available chat model if needed. Saving a NIM connection checks the model listing. Listings may include models that cannot answer chat requests. Availability, generation permissions and quota can vary independently.

- **Key storage.** Each connection supports up to ten keys. Blank fields retain the current set. Supplying a new set replaces all keys on that connection. Jarvis can also offer an explicit import from named provider environment variables such as `GEMINI_API_KEY`, `NVIDIA_API_KEY`, `NVIDIA_API_KEY_1` or `NVIDIA_API_KEY_2`. Restart Jarvis after changing them. Only choose import if you want to store those keys. Import is bound to the provider's official endpoint. Jarvis does not search personal files, browser storage or other apps for credentials.
- **Automatic selection.** Mark each desired connection **Include in Auto mode** and click **Auto** in the top bar. Review the proposed services. Auto can include detected Codex and Hermes installations. They still need a working sign-in. Ask first reviews each request. Auto favors local or Gemini models for short questions, NVIDIA for reasoning, Codex for code and Hermes for planning. It considers recent use and availability. Explicitly naming a provider pins that request. Choosing a connection in the Assistant menu turns Auto off.
- **Rate limits.** Jarvis distributes calls among configured keys. When a provider returns HTTP 429, chat routing temporarily pauses that server, respects its retry interval and can try a different enabled provider. Gemini speech has its own cooldown and falls back to Windows. Already-issued agent requests are never replayed automatically. Shared project quotas still apply. See **Connections** for recent request counts and **Activity** for routing details.
- **Data boundaries.** Auto may send an unmatched question to any enabled service. Ordinary chat history stays separate by connection. Screen images use Gemini in cloud Auto strategies and require approval. Local chat mode requires a local vision-capable connection. Screen and page text use the selected provider and require approval. These requests never switch destinations in the background.

## Projects, memories and code

Use **Workspace → New project** to create a folder or choose a project from the list. The initial project is **Default**. Switching clears in-memory chat and recent activity, and detaches selected external sessions. Saved files, memories and existing external conversations remain intact.

| Scope | Example | Where it applies |
| --- | --- | --- |
| Global | “Remember globally my time zone is Asia/Kolkata” | All projects |
| Preference | “Remember my preference use short examples” | All projects |
| Project | “Remember for this project the dashboard uses TypeScript” | Current project only |

Review, edit or remove entries under **Workspace → Memory**. Select **Keep this memory on this PC only** to exclude it from automatic model context. Preferences and simple identity facts can apply across topics. Other notes must pass a relevance filter. Enable **Use memory for answers** to include a bounded selection of relevant entries. Jarvis ranks word matches, scope and recency and shows the proposed notes and destination before each send. Decline to cancel. An external agent may retain approved content in its conversation. Keep passwords, tokens and confidential material out of memory.

Under **Files & code**, create a text or source file like `src/hello.py`. Save directly from the editor or choose **Ask Jarvis**. Try the following in Assistant.

- “Write code in hello.py to print a welcome message”
- “Edit hello.py to ask for the user's name”
- “Create file notes.md containing Release checklist”
- “Save the last answer as summary.md”
- “List project files” or “Read file hello.py”

Generated files have two review steps. First check the model request, including the current contents for edits. Then inspect the result and decide whether to save. Jarvis saves text without running it. It rejects changed versions, paths outside the project, symbolic links, reserved Windows names and unsupported extensions. The editor supports small UTF-8 text files up to 128 KiB. Assisted edits are limited to 30,000 input characters. Use names without spaces in spoken code-generation commands.

**Version history** keeps up to ten prior saves per text file in each project. Changed line positions are highlighted for files of up to 2,500 lines. **Load as draft** leaves the disk file unchanged until you save. **Clear history** deletes earlier saves of the selected file. These copies and routines are plain text. Avoid storing secrets and back up the entire workspace.

**Open folder** shows the current project's files in Explorer. Under `%APPDATA%\Jarvis\Workspace`, global and preference memories are in separate JSON files. Each `projects\<name>` folder contains its own project memory and `files` directory. These files are plain text. Back up this folder alongside your notes. Uninstalling preserves it.

## Controls and examples

Press **Ctrl + Shift + Space** to listen while the microphone is enabled, or to stop the current request or reply. The orb and microphone button work as alternatives if the shortcut is already assigned. Press **Esc** in the app or use the overlay’s × to dismiss. Stopping cannot undo work already completed by a website, application or provider.

Choose **Assistant → View all** for searchable examples. Select one to edit before sending. Use **Activity** for the full answer, details and saved items.

| Goal | Try saying |
| --- | --- |
| Music and video | “Play Yellow by Coldplay on YouTube”, “Play the second result”, “Pause YouTube”, “Skip ahead thirty seconds”, “Loop the song”, “Set video speed to one point five”, “Turn captions on” |
| Search | “Find images of the northern lights”, “Search for coffee on Google Maps”, “Search Wikipedia for neural networks”, “Open example dot com” |
| Tabs and pages | “List tabs”, “Switch to tab two”, “Read this page”, “Find Saturn on this page”, “List links”, “Open link number two”, “Close this tab” |
| Windows | “Open Notepad”, “Open Downloads”, “Set volume to forty percent”, “Switch windows”, “Scroll down”, “Show desktop” |
| Read and control | “Read this window”, “Read my screen”, “Click Save”, “Click here”, “Type Hello world”, “Take a screenshot” |
| Schedules and notes | “Remind me tomorrow at 8 AM to call Sam”, “Wake me up at 7:30 AM”, “Take a note buy milk”, “Show my notes”, “Cancel last timer” |
| Quick answers | “What is 15 percent of 220”, “Convert five miles to kilometers”, “What time is it in Tokyo”, “Flip a coin” |
| With a connected model | “Summarize this page”, “Explain my screen”, “Translate this window into Spanish”, “Look at my screen and describe the chart”, “Ask Codex how recursion works”, “Ask Hermes to review the last answer” |

**Browser behavior.** Install a current Microsoft Edge or Google Chrome if neither is present. Jarvis tries Edge first. It controls tabs in a dedicated profile and keeps that profile between runs. Sign-ins from your usual browser are separate. Searches go to the requested websites. For YouTube, Jarvis tries a regular video result and checks that the player clock advances. Consent, ads, restricted videos, blocked autoplay or site changes can require a manual choice. It will leave the page available when it cannot confirm playback. Quitting Jarvis closes its browser windows.

**Windows behavior.** Keep the target window in front. For “click here” put the pointer on the target before speaking. Named clicks require one visible matching label. Typing requires a supported editable field and accepts one line of up to 120 characters. It does not press Enter. Confirm the target on screen. A changed or expired target can cancel the action. Password controls, terminal windows and elevated windows have restrictions. A confirmed screenshot goes to Pictures. Screen reading tries local Windows OCR on the active window's display and falls back to accessible window text. “Read this window” uses accessible text directly. Images, games and custom controls may expose little text.

## Choose a model

After setup, select **On device** for built-in commands without model requests. For open-ended questions, choose **Connections**, then a provider. Saving selects that connection. Try a short question after saving to verify access. Your model or service may charge for usage.

| Connection | Setup |
| --- | --- |
| OpenAI-compatible | Enter an HTTPS API base such as `https://your-server.example/v1`, an optional bearer key, and a chat model ID. Use **Sync models** if the server offers `/models`. Jarvis calls `/chat/completions`. |
| OpenAI or Responses API | Use the API key from your provider. Pick a compatible model. The Responses profile calls `/responses` and requests `store: false`. |
| Ollama or LM Studio | Start the local server and load a model. The default base addresses are `http://127.0.0.1:11434/v1` and `http://127.0.0.1:1234/v1`. Sync, select the model and choose **Save and use**. |
| OpenRouter, Groq, DeepSeek, Mistral or xAI | Choose the preset, provide its API key and select a chat model available to your account. A preset model may be unavailable in your region or plan. |
| Codex CLI | Install and sign into the CLI in your Windows account. Use **Find installed agent**. Leave the model blank for the CLI default. **Load recent threads** reads the local thread index. Pick one, paste a thread ID or leave it blank to start fresh. Save and use. |
| Hermes CLI | Use an installed and configured Windows `hermes.exe`. Find it, load recent CLI sessions or enter a session ID. Save and use. Restart Jarvis after changing PATH. |
| Hermes Gateway | Start your Hermes API server. The default is `http://127.0.0.1:8642/v1` with model `hermes-agent`. Enter its `API_SERVER_KEY` when configured. Load a gateway session or supply the same session ID in both clients. This also works when Hermes is in WSL and its server is reachable through Windows localhost. |

Use HTTPS for remote API endpoints. Plain HTTP is limited to loopback. Give the base path without credentials, query parameters or fragments. Changing a server address requires a new key or removal of the old one. The custom server option supports manual IDs when a model list is unavailable.

**Switch and resume.** The provider menu in Assistant switches saved connections. “Ask Ollama for a study plan” and “Ask Codex how recursion works” can use another configured connection for one request. “Ask Hermes to review the last answer” shows the excerpt before sharing. Review prompts and cross-provider requests need approval. Each CLI and gateway can continue its selected conversation across launches. Gateway and CLI conversations are distinct. Jarvis does not mirror every chat, file or credential between accounts. **New chat** clears local context and detaches any current thread. **Disconnect** removes the saved profile and key from Jarvis. Neither deletes an external service's history.

## Permissions and privacy

- Voice recognition uses the bundled Vosk models locally. Jarvis does not save microphone recordings. Nearby people, speakers or a TV can trigger it. Say “stop listening” or use the tray to turn the microphone off. Screen lock suspends listening.
- With an API connection active, unmatched requests and bounded recent history and compact summaries for that connection can go to its server. Pick **On device** to stop this automatic routing. Built-in actions are parsed locally. Jarvis does not execute a model answer as a Windows command.
- Local reading and model analysis are separate. **Explain my screen** and **Summarize this page** preview text for a separate model request. **Look at my screen** previews one JPEG of the display containing the pointer and requires a vision-capable API model. Review private content carefully before selecting **Allow once**. The app does not continuously stream your screen.
- In Ask first, each agent prompt requires approval, including a resumed turn. Codex is started with its read-only sandbox requested. Hermes CLI is started with the clarify toolset requested. External agents, especially a gateway, can have separate tools, history and permissions. Only connect a trusted configuration. Agent approval can permit the agent to use its own tools.
- Saved API keys use Electron safeStorage with Windows DPAPI. Other programs running as your Windows account may have access. The most recent 50 activity entries are in memory. **Clear recent** clears that display history. Use **New chat** separately to clear model context. Notes, alarms and reminders live in plain text in `%APPDATA%\Jarvis\utilities.json`. Keep Jarvis running for timely alerts. An overdue alert can appear when the app reopens.
- Uninstall using Windows **Installed apps** or **Apps & features**. For the extracted version, turn off startup and quit before removing its folder. Personal data and the dedicated browser profile remain under `%APPDATA%\Jarvis`. Back up notes before removing that directory if you want a full local reset.

## Troubleshooting

- **No wake response** — In Windows Settings, allow desktop apps to use the microphone. Choose a working default input. Open Jarvis Settings, choose **Retry** and wait for **Wake word on**. Use the shortcut or type unusual names if the active speech model misses them.
- **Captions without sound** — Check output volume and the **Spoken replies** switch. Install a local English Windows voice under speech settings. Select it in Jarvis.
- **Cannot control an app** — Check **Windows control**. Use an ordinary, non-elevated window. Managed devices may restrict PowerShell, UI Automation and OCR. Windows PowerShell 5.1 and the appropriate OCR language pack provide the desktop features.
- **Cannot connect** — Check the base URL, server status, key permissions and model ID. The Codex integration uses the installed CLI login. A browser or desktop chat session alone may not supply it. Use a current Hermes CLI or the API gateway.

## Build from source

Keep private credentials out of commits. The included `.env.example` lists optional names. If you use a local `.env` for development, load it explicitly into your terminal environment. The installed app accepts keys in Connections. Tests use synthetic data and require no cloud keys.

Use Node.js 24 with npm and an internet connection for development dependencies and the Electron runtime. Both offline voice archives are included in the source ZIP. From the Jarvis project directory run the following in PowerShell.

```powershell
npm ci
npm run model
npm test
npm start
```

Quit the app, then build and verify the x64 Windows package.

```powershell
npm run dist
npm run verify
```

The installer and unpacked application appear in `dist`. To regenerate the speech archives, use `npm run model -- --restore`. It checks each original ZIP against a pinned SHA-256 before repacking. The build scripts use tar and curl, plus unzip for a restore on Linux. See [verification](docs/verification.md) for extended test options, sources and the Windows acceptance checklist. Third-party notices are in [assets/licenses](assets/licenses/NOTICE.txt).


## Windows automation

Pushes to main and pull requests run the standard tests, verify the two speech models, build the Windows x64 installer and check its payload. Find the installer, portable and source ZIPs, preview, voice sample and checksums in the **Jarvis-Windows-x64** workflow artifact.

For maintainers, create a draft GitHub release with a tag matching the package version, such as `v4.4.0`. Use **Actions → Test and package Jarvis → Run workflow** on main and select the option to attach files. Publish the draft against the commit that passed the workflow. Publishing the tag does not start another upload. The workflow can replace files in a matching draft only. Review the files before publishing. No Gemini or NVIDIA keys are required for this workflow.
