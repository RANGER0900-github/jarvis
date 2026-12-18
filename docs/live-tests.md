# Jarvis 3.0 | Provider and load checks

Used two temporary keys, one per provider, with synthetic prompts and the official HTTPS endpoints. Only short test text went to the services. No production files, user memories, screen content or live microphone recordings were used. Credentials are excluded from the release. Revoke the test credentials and use new credentials for daily use.

## Live results

Both provider catalogs were reachable. The test saw 73 Gemini entries and 33 NVIDIA entries. Access, inventory, capacity and costs can change. The numbers below describe one run in a Linux build environment.

| Endpoint and model | Workload | Observation |
| --- | --- | --- |
| Gemini 3.8 Flash-Lite TTS, Charon | Two short Roman Hinglish scripts, including an actual Jarvis voice module call | Both generated WAV audio. The first returned in 2.20 seconds. The final script drives the preview. |
| Gemini 3.8 Flash TTS, Charon | One short Roman Hinglish script | A 24 kHz WAV returned in 2.85 seconds. |
| Gemini 3.1 Flash-Lite | Three short isolated chat requests through Jarvis | 3 correct answers in 26.08, 1.32 and 0.73 seconds. |
| NVIDIA Nemotron 3.5 Lightning | Three short isolated chat requests through Jarvis | 3 correct answers in 15.33, 16.84 and 8.96 seconds. A separate direct check also succeeded. |
| Gemini 3.8 Flash | Five direct calls including two small concurrent bursts, then one request through Jarvis | One correct answer in 33.74 seconds, two HTTP 503 high-demand responses and three timeouts, including the 100-second app test. |
| NVIDIA Nemotron 3 Ultra | Same six chat attempts | Five 80-second client timeouts and one 100-second client timeout. It was listed in the catalog. The cause of the slow responses was not established. |
| Gemini 3.8 Flash-Lite chat candidate | One compatibility check | HTTP 404. This chat ID was excluded. The similarly named speech model worked. |

The arithmetic prompt asked for 12 times 11. It checks delivery and a simple response only. Live tests were bounded at two simultaneous requests per service. A client timeout cannot establish that a provider stopped work or that a request was free. These checks do not estimate the providers' maximum capacity or guarantee future performance.

**Recommended setup.** Choose Auto and the Fast routing strategy for short voice conversations. It uses Gemini 3.1 Flash-Lite and Nemotron 3.5 Lightning for automatic chat when it chooses those connections. A new Gemini profile starts with 3.1 Flash-Lite. A saved profile retains its model. NVIDIA still defaults to Nemotron 3 Ultra for manual selection. Use Test chat on the saved model in Connections to verify account access. If needed, select the Lightning model manually for explicit NVIDIA requests.

## Repeatable local load checks

The suite includes 10,000 simulated routing decisions with 12 synthetic key slots, shared provider origins, injected 429s and a controlled clock. It also exercises 1,000 simulated isolated chat requests with up to 20 outstanding at once, checking destination-specific credentials and the absence of shared chat history. These simulations use no live quota.

Run from the extracted source folder after npm ci.

```powershell
node --test test/workflows.test.js test/upgrade.test.js
```

See [all automated checks](test-results.txt) and [native platform limits](verification.md).
