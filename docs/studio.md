# Jarvis Studio 4.0

Choose **Studio** from Assistant. The plus button accepts one local file or you can drop a supported file onto Assistant. The top overlay and the Studio footer show task status. Use Ctrl + Shift + Space to cancel. For longer requests, short progress messages use a local voice when available. Turn them off under Studio → Tools.

## Things to try

| Say or type | What happens |
|---|---|
| Canara Bank SIP calculator banao | Look up the public rate and build a projection. Change the amount, term, assumed return or annual increase. |
| Monthly paanch hazaar kar do, duration pandrah saal rakho | Update the active calculator. |
| Restore previous version | Restore an earlier revision as a new version. |
| Ab iska PDF bana do | Save the current result to the project’s exports folder. |
| Deep research on offshore wind in India | Examine public sources, show evidence and request a synthesis if a chat API is enabled. |
| Compare OLED and LCD | Open a reusable comparison with a connected chat API. |
| Build a focus timer mini app | Create a self-contained HTML app. Inspect its source with Code. |
| Extract images from this page | Inspect the active Jarvis tab’s public URL without cookies, then choose Analyze or Save. |
| Analyze this video and describe 00:35 | Attach a video or include a public YouTube URL. |
| Kal wala research continue karo | Open the most recently saved research in this project. |
| Play Yellow on YouTube, then “Thoda volume kam kar do” | Adjust the tracked player when its video still matches. Ask for system volume explicitly to change Windows audio. |

## Data and controls

- The shield beside Auto controls browser, Windows, project, research, media, cloud and agent access. Selecting Full access immediately enables those categories and skips Jarvis task confirmations. Tray → Turn off Full access restores earlier switches. Locking the screen cancels work and suspends listening. Full access does not turn on your microphone, supply credentials, switch your model, elevate Windows privileges, bypass website sign-in or change external agent policies. Manual deletion, skill installation and OS dialogs remain deliberate controls.
- Project data stays under the active project's **studio** directory inside the existing Workspace. Each artifact retains its latest version and up to ten earlier revisions. Local files are plain text. Use Open exports to find PDF, HTML or CSV files. Deleted artifacts do not delete earlier exports. Only export HTML you trust. Custom app code runs inside an isolated preview with network requests, pop-ups and privileged APIs disabled. HTML exports use a sandboxed frame for custom apps. PDF exports are static. CSV exports apply to tables and projections.
- Studio → Context controls per-project and per-provider extractive summaries. The app estimates tokens using UTF-8 bytes, compacts history at 70% of a 12,000-token working budget and keeps recent messages. Summaries can include personal details. Review or forget them and disable retention here. Isolated screen, media and research requests stay outside reusable chat history. Manual memories have separate controls. Activity shows the last 100 local task outcomes without prompts.
- Quick research considers up to five sources, Deep up to twenty. Public HTTPS pages are fetched without credentials. Browser search requires browser permission. Optional Tavily search uses a key saved with Windows protection and may cost money. Sites can block access. Direct official links work independently of discovery. A synthesis can contain mistakes. Open Sources to check the underlying excerpts. If generation fails, research can return extracts only.
- The SIP tool assumes beginning-of-month payments and an annual return divided by twelve. The default 12% is an editable example. Fund returns are uncertain. The optional Canara comparison uses the domestic general public callable deposit bracket under ₹3 crore, quarterly growth converted to monthly equivalents, fixed instalments and supported whole-year terms. Bank rules, daily rounding, taxes and fees can change the payout. An unavailable or unrecognized rate is omitted. See [recurring deposits](https://www.canarabank.bank.in/recurring-deposits) and [term rates](https://www.canarabank.bank.in/term-deposits-rate-of-interest-p.a.).
- Attach JPEG, PNG, WebP, MP4, WebM, PDF or UTF-8 CSV files up to 80 MiB. CSV files are limited to under 2 MB, 2,000 data rows and 40 columns. PDF text preview covers up to 60 pages or approximately 65,000 characters. PDF analysis uses the first 32,000 extracted characters or up to four scanned pages if no text was found.
- Media routing supports NVIDIA Nano Omni, Super VL, Gemini and compatible selected APIs. Auto can try another enabled provider if a request fails. Pin a provider in Tools to restrict routing. Public YouTube links use Gemini’s video API. Analysis depends on availability, codec and quota. Short MP4 files up to 12 MB can use direct Nano Omni input. Sampling otherwise sends up to twelve labeled frames in groups of four, or three near a timestamp. Sampled frames do not convey audio and may miss events. Collection works with public image and direct video links in page HTML. Protected streams and signed-in media are outside this workflow.
- Generative artifacts need a configured chat API. CLI agents retain their separate chat flow. Choose Studio → Skills for built-in capabilities and reviewed instruction imports. Paste a public GitHub folder or SKILL.md link using a simple branch name, or choose a local folder. Review the contents and license before installing. Use “Use skill layout to draft a design brief” with your imported name. Imports are instruction-only, project-specific and limited to 64 KB. Jarvis never installs the referenced scripts. The design follows [Agent Skills](https://agentskills.io/specification), with ideas from [Anthropic Skills](https://github.com/anthropics/skills), [OpenAI Skills](https://github.com/openai/skills) and [Open Deep Research](https://github.com/langchain-ai/open_deep_research).

## Verification

The Studio tests include 210 parameterized English and Hinglish command scenarios, finance checks, 100-turn context retention, permissions, privacy and project isolation. The optional Electron run uses a temporary profile and mock chat, exercises real PDF generation and re-reading, edits, version restore, CSV, a functional sandboxed mini-app, outbound network blocking, project library and restart. See the existing [extended test instructions](verification.md#how-to-run-the-extended-checks).

Live synthetic tests used a yellow square on blue. Gemini 3.1 Flash-Lite, NVIDIA Nano Omni and NVIDIA Super VL identified both colors in a JPEG. Nano Omni did so with a four-second MP4 as well. These tests do not measure real video accuracy. The silent demonstration records the actual Electron interface on a virtual Linux display with scripted typing, including a live Canara lookup. No API keys are included.

See [Windows builds](https://github.com/RANGER0900-github/jarvis/actions/workflows/windows.yml) for Windows Server installer checks. Interactive Windows 10 and 11 use, physical microphones, real desktop automation, Tavily and live YouTube analysis need separate verification.
