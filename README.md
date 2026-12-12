# Orca VR

Orca VR is a local Three.js scene for Orca agents and bot chats. Use a mouse on desktop or work in a real Orca chat with PS VR2 Sense controllers on Windows.

## Run on desktop

Start Orca. In an Orca terminal in this checkout, use Node.js 22.18 or later:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite in a WebGL 2 browser. All workspaces and bots share one scene. Click an object to open its card. Click a group in the catalog to fold it into one marker; click the marker to expand it. **Продолжай** sends the literal message **продолжай** to that agent or bot chat. Opening the card does not send anything. Use **Обновить** to reload the scene.

The Node bridge reads `orca worktree ps --json`, `orca bot list --json` and `orca bot chats --bot <id> --json` from the local Orca instance. It uses `ORCA_CLI_COMMAND` when set, otherwise `orca` from PATH. Launch from Orca so the CLI can identify the sender. Missing or closed recipients cannot receive the command. An accepted send is a receipt from Orca, not a reply from the agent.

The server binds to loopback. Chat previews stay in memory; no credentials or exported chats belong in this checkout.

Choose **От первого лица** to enter the scene at eye level. Use WASD to walk, drag the mouse to look around, and click a beacon to select it. Click the scene to resume keyboard control after using the catalog. **Esc** or **Вид сверху** returns to the overhead view.

## Verify

```sh
npm test
npm run build
npm run preview
```

Tests use invented recipients. Preview serves the built scene with the same local bridge.

## VR chats on Windows

Run the bridge and a WebXR-capable desktop browser on the Windows PC connected to the headset. Open the printed loopback URL there. A browser running inside a standalone headset resolves loopback to the headset itself. In a Windows Orca terminal, use the native `orca.exe` launcher. The CLI must support `agent launch`, `chat rename`, `agent list`, `agent read` and `agent send`. The bridge invokes the native executable directly, including when Orca supplies its bundled `orca.cmd` wrapper.

### PS VR2 Sense hands

Use the PS VR2 PC adapter, the PlayStation VR2 app, paired Sense controllers and SteamVR as the active OpenXR runtime. Open the loopback page in **desktop Chrome** and choose **VR · PS VR2 Sense**. A left and right hand appear at the reported controller grips. The panel sits within arm’s reach. [Sony PC setup](https://www.playstation.com/en-us/support/hardware/pc-ps-vr2-set-up/)

| Movement | What it does |
| --- | --- |
| Extend the index finger and push a control | The fingertips and palm meet the panel. It gives up to 14 mm under contact. Crossing it with the index fingertip presses once. Withdraw before pressing again. |
| Aim, squeeze the trigger, then release | The fingers form a pinch. Releasing on the same control selects the chat, types a key or presses a button. Grip and release also select. |
| Grab the history and drag vertically | Hold the grip or trigger over the text. Moving down reveals earlier lines and moving up reveals later lines. The arrow buttons also scroll. |
| Touch the trigger, grip or thumb control | The model uses the reported touch and analog values. Index follows trigger, three fingers share grip, and thumb reacts to touchpad/thumbstick contact and pinching. The desktop status shows profile, trigger/grip percentages and touch bits for standard buttons 0–3. |

These are approximate finger poses. Sony lists finger-touch detection among the features supported on PC. Chrome receives the inputs SteamVR exposes. A touch bit can also follow a button press, so test light contact without pressing to check which capacitive inputs are available on your rig. WebXR’s standard mapping identifies trigger, squeeze, touchpad and thumbstick. Independent angles for every finger are unavailable through that mapping. With an unmapped gamepad the app uses the WebXR select/squeeze events it receives and reports that mode. Other headsets with WebXR hand joints can still use **VR · без контроллеров**. [Sony PC feature list](https://blog.playstation.com/2024/06/03/playstation-vr2-players-can-access-games-on-pc-with-adapter-starting-on-august-7/) · [WebXR Gamepads](https://www.w3.org/TR/webxr-gamepads-module-1/) · [WebXR Hand Input](https://www.w3.org/TR/webxr-hand-input-1/)

### Gaze dictation and privacy

Sony lists eye tracking as unavailable on PC. The gold ring uses **head gaze** from the WebXR viewer pose. Keep it on a named directory row or the open chat’s title for 1.2 seconds. The chat opens and **● СЛУШАЮ** shows the locked recipient and live recognition. Looking elsewhere keeps the same recipient. Opening another chat, cancelling, leaving VR or losing session visibility stops capture. [Sony PC feature list](https://blog.playstation.com/2024/06/03/playstation-vr2-players-can-access-games-on-pc-with-adapter-starting-on-august-7/)

**Vosk recognizes Russian or English on the PC in a browser worker.** First preparation downloads the selected language model (about 39 MiB) through the loopback bridge and checks its SHA-256. The browser caches the model for that origin. Clearing browser storage can require another download. Microphone audio goes to the local recognizer. The speech pipeline stores no recordings and uses no cloud STT. Sending the reviewed text goes through the usual Orca chat and its configured agent provider. [Vosk browser engine and model source](https://github.com/ccoreilly/vosk-browser)

Choose the language and press **Проверить микрофон и модель** before entering VR. Grant microphone access to the loopback page. **В черновик** keeps the words shown on the panel and stops the microphone. A 30-second session also ends in a draft. Review or edit the draft, then deliberately poke or trigger **Отправить**. Speech, silence and gaze alone cannot send a message. **Отмена** discards the current dictation. Select **Выкл.** for keyboard-only use. A microphone or model error appears on the desktop during preparation and in VR if a capture fails.

### Headset acceptance

Start Windows Orca and open PowerShell at the **root of an existing local Orca workspace** where Codex chats can run. Install Git, Node.js 22.18+ with npm, and desktop Google Chrome. The block clones public `main` into a fresh temporary folder, builds the app, starts its loopback bridge on port 4173, creates a dedicated chat in the original workspace, verifies its 15 numbered lines through the bridge and opens Chrome on Windows. Each run creates a new test chat. If the port is occupied, startup stops before chat creation.

```powershell
$vr = Join-Path ([IO.Path]::GetTempPath()) ("orca-vr-" + [guid]::NewGuid())
git clone --branch main --single-branch https://github.com/zored/orca-vr.git $vr
if ($LASTEXITCODE) { throw 'Could not clone orca-vr main' }
$npm = if ($env:OS -eq 'Windows_NT') { 'npm.cmd' } else { 'npm' }
Push-Location -LiteralPath $vr -ErrorAction Stop
try { & $npm ci; if ($LASTEXITCODE) { throw 'npm ci failed' } }
finally { Pop-Location }
& $npm --prefix $vr run headset
if ($LASTEXITCODE) { throw 'Headset startup failed' }
```

1. Connect the PS VR2 through its PC adapter. Pair both Sense controllers, start SteamVR and select SteamVR as the active OpenXR runtime. Record the Chrome and SteamVR versions.
2. Run the PowerShell block above. Leave the terminal open and note the unique **🧪 VR Hand Check** name printed with **Ready**. In Chrome at `http://127.0.0.1:4173/`, choose the language and check the microphone and model.
3. Enter **VR · PS VR2 Sense**. Move each controller, rest a finger on the trigger, then pull the trigger and squeeze the grip. Compare the rendered finger poses and desktop input readout. Check that an extended fingertip depresses the panel and a poke activates once.
4. Aim at the dedicated chat with a controller and trigger-release or poke its row. Grab the numbered history, drag down and up, and verify that the visible numbers change. Poke a keyboard key and backspace to check typing.
5. Hold the gold head-gaze ring on the open chat title for 1.2 seconds. Verify **● СЛУШАЮ** names the correct chat. Dictate a unique short phrase, wait for the words to appear, then activate **В черновик** and check the draft. The Orca tab should still contain only the fixture and its response.
6. Poke or trigger-release **Отправить** once. Confirm the same user message appears once in the headset history and the named Windows Orca tab. If queued, wait and press **Обновить**. Exit VR and stop the bridge with Ctrl+C.

**Verification boundary.** On macOS, Chrome with IWER emulated tracked controllers and a head pose. The local Russian and English Vosk models recognized synthetic audio fed through a microphone-like media stream. The test opened the dedicated real Orca chat by head dwell, scrolled with a grip drag, typed with an index poke and sent only on explicit confirmation. Independent transcript reads confirmed the English and Russian messages. The Russian model loaded again with model downloads blocked. Denied microphone permission and an unavailable model produced visible errors. The Windows PowerShell setup was previously exercised with PowerShell on Mac. Native Windows, PS VR2/Sense sensor exposure, physical contact alignment, headset microphone quality and wearing comfort still require the hardware check. [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime)
