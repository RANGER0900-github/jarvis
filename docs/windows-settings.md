# Windows Intelligence · Jarvis 7.4 preview

Enable **Windows control** in Permissions. Use the main Jarvis box or the wake word. Start with **List Windows settings** for the 122 navigation destinations. Jarvis sends a fixed Settings URI and checks for the Settings process. Windows can redirect pages based on build, policies, drivers and hardware. A page launch does not verify a setting change.

## Commands

| Area | Examples | Behavior |
| --- | --- | --- |
| Bluetooth | Show paired Bluetooth devices · Connect to JBL speaker via Bluetooth · JBL connect karo · Disconnect it · Reconnect it | Enumerates paired classic Bluetooth devices, reports available battery data, checks connection and attempts to switch playback. The last verified device stays in context for five minutes. |
| Pairing | Pair a Bluetooth speaker | Opens Settings. Put the device in pairing mode, choose Add device and confirm the pairing in Windows. Retry the connection by name. |
| Sound | List speakers · Switch audio output to JBL · List microphones · Switch microphone to Blue Yeti | Reads active Core Audio endpoints and verifies the Windows multimedia default. Apps with separate output settings may need their own changes. |
| Preferences | Save current speaker as preferred · Save current microphone as preferred · Use my preferred speaker · Forget my preferred audio devices | With local memory enabled outside private mode, saves device identity hashes on this computer. Reconnect the device before selecting its output. |
| Defender | Run a Windows Security scan · Run a full scan · Scan my Downloads folder · Check scan status · Scan complete hua? | Quick scan by default. Custom scans require file access and accept Downloads, Documents, Desktop, Pictures or an explicit local Windows path. |
| Protection | Check Defender status · Update security intelligence | Requires active Defender for updates. Review detections and remediation in Protection history. |
| Network | List Wi-Fi networks · List saved Wi-Fi profiles · Connect to Wi-Fi Home · Disconnect Wi-Fi · Check internet | Uses a saved profile by name. Verify Wi-Fi association separately from internet access. Enter new passwords directly in Windows. |
| Display | Identify displays · Brightness 60 percent karo · Turn on night light | Brightness requires one supported active WMI display. External monitors often require physical controls. |
| Power | Check battery · Check power plan · Set power plan to Balanced · Turn on battery saver | Uses available plans and accessible switches. Enabling Personal check-ins allows low-battery suggestions, limited to one per day outside quiet hours. |
| Updates | Check for Windows updates · Open update history · Install Windows updates | Searches with Windows Update Agent. Review installation and restarts in Windows. |
| Diagnostics | Check system resources · Check storage · Check network · Clean up storage | Reports available system data and guides cleanup. File deletion stays manual. |
| Navigation | Open printers settings · Open camera privacy settings · Touchpad settings kholo · Open startup apps settings · Explain night light | Settings pages cover privacy, personalization, accessibility, audio, accounts, storage and more. Explanations are available for selected topics. |

Try **JBL connect karo, brightness 60 percent karo, aur security scan start kar do**. Jarvis resolves the device, adjusts brightness and starts a scan. A dependent step pauses if an earlier operation cannot be verified. Independent requests can continue while Defender works.

## Verification and permissions

- Ask first reviews changes. Full access skips Jarvis permission prompts. Both modes ask when several devices match. Use the inline options or a spoken reply like “doosra wala”. Duplicate Windows display names can require manual selection.
- Devices are re-enumerated before changes. Expired or changed targets require another request. Windows-owned consent dialogs, PINs and administrator prompts stay with you. Jarvis does not disable protection.
- Bluetooth and sound selection and supported switches use Windows accessibility controls. Layouts can differ. English control labels and one Wi-Fi adapter with English netsh output are needed for some operations. Location privacy rules may limit Wi-Fi scans. Bluetooth LE-only devices may be missing. For unsupported controls, open the corresponding page and complete the action there.
- A scan launches Microsoft's MpCmdRun process and checks Defender operational events. Jarvis polls for matching completion, failure or cancellation every 30 seconds for up to 48 hours. Only the scan ID and start time go in the scan watcher file outside private mode. Local command history and the job journal may also contain requests and responses. Locking or disabling Windows control pauses monitoring. Closing Jarvis or cancelling an assistant request does not cancel a scan already running in Defender. Check Windows Security before retrying an uncertain start.
- The Windows x64 installer is unsigned. Back up the existing profile on the same PC and exit the tray app before upgrading.

## Validation

Run `node --test test/windows-settings.test.js` and `npm test`. Windows CI runs the native storage read and compiles the helper with simulated Defender events. Simulated workflows validate routing, choices, revocation, cancellation, preferences and recovery. They do not certify real devices.

On Windows 10 and 11, check a paired speaker, two similar names, a powered-off device, playback readback, switching microphones, duplicate requests, brightness with and without a built-in screen, a saved Wi-Fi profile, a Defender quick scan and a Jarvis restart during a scan. Verify the results in Settings and Protection history. Record the OS build, UI language, device model and outcome without sharing private device identifiers.

## Microsoft references

[Settings destinations](https://learn.microsoft.com/windows/apps/develop/launch/launch-settings) · [Bluetooth connection state](https://learn.microsoft.com/uwp/api/windows.devices.bluetooth.bluetoothdevice.connectionstatus) · [Core Audio endpoints](https://learn.microsoft.com/windows/win32/coreaudio/mmdevice-api) · [Defender command line](https://learn.microsoft.com/defender-endpoint/command-line-arguments-microsoft-defender-antivirus) · [Defender events](https://learn.microsoft.com/defender-endpoint/troubleshoot-microsoft-defender-antivirus) · [Wi-Fi profiles](https://learn.microsoft.com/windows-server/administration/windows-commands/netsh-wlan)
