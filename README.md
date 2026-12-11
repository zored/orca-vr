# Orca VR

Orca VR is a local Three.js scene for Orca agents and bot chats. Use a mouse on desktop or open a real Orca chat in VR with tracked hands.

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

Choose **VR · руки**. Point either hand until a colored dot lands on a control, then bring your thumb and index finger together. Open your fingers between presses. The in-headset directory lists local Orca agent chats, with workspace and a short identifier to distinguish repeated titles. Pinch a row to read the latest 100 entries. **Раньше** and **Позже** scroll the loaded text. Orca flags a limited history when it omits content.

The keyboard supports English, Russian, numbers and punctuation. **Отправить** submits the draft to that chat as a user message. A busy chat can queue it. **Обновить** rereads the chat after a queued message or agent reply arrives. If the send outcome is uncertain, check the transcript before retrying.

### Hand-tracking support

| Layer | What the hand mode requires |
| --- | --- |
| WebXR | An immersive VR session that grants the required `hand-tracking` feature, an input source with `XRHand`, valid thumb and index tip poses, and a target ray. An unsupported session shows a launch error. Missing poses show a tracking message inside VR. [WebXR Hand Input specification](https://www.w3.org/TR/webxr-hand-input-1/) |
| Windows OpenXR runtime and browser | The active runtime must provide articulated hands. Chromium’s OpenXR implementation checks for `XR_EXT_hand_tracking` plus a targeting extension from its supported set. A headset or controller appearing in SteamVR alone cannot establish browser hand support. [Khronos extension](https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_EXT_hand_tracking.html) · [Chromium feature check](https://chromium.googlesource.com/chromium/src/+/main/device/vr/openxr/openxr_hand_tracker.cc) |
| PS VR2 + SteamVR on PC | Sony documents the PC adapter, SteamVR and Sense controller pairing. Its PC setup does not document a controller-free WebXR hand-joint path. Treat bare hands on the stock setup as unconfirmed. **VR · контроллеры** explicitly starts a separate tracked-pointer session with trigger selection. [Sony PC setup](https://www.playstation.com/en-us/support/hardware/pc-ps-vr2-set-up/) |
| Quest over PC Link | Meta lists Quest 2, Pro and 3 as supported PC devices for its native OpenXR hands sample. Enable hand tracking on the headset. For wired Link, connect a Link-compatible USB cable and launch Link. For Air Link, put the PC and headset on the same network, enable Air Link in the headset’s Link settings, pair the PC, confirm the pairing code, then launch Link. In the PC app select **Settings → General → OpenXR Runtime → Set Meta Horizon Link as active** and enable **Settings → Developer → Developer Runtime Features**. USB and Wi-Fi carry the PC session. Confirm bare-hand poses in desktop Chrome with the check below. [Meta PC sample](https://github.com/meta-quest/Meta-OpenXR-SDK/tree/main/Samples/XrSamples/XrHandsAndControllers) · [PC runtime settings](https://developers.meta.com/horizon/documentation/unity/unity-link/) · [Link and Air Link setup](https://www.meta.com/help/quest/509273027107091/) |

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

1. Connect the headset and activate its PC OpenXR runtime using the table above. For PS VR2, start the PlayStation VR2 app and SteamVR. Record the headset, active runtime and desktop Chrome version.
2. Run the block and leave its terminal open. Look for **Ready** and the unique **🧪 VR Hand Check** name. Desktop Chrome should show the scene at `http://127.0.0.1:4173/`.
3. Choose **VR · руки**, grant VR permission, put the controllers aside and raise an open hand. Expect **Руки: 1** or **Руки: 2** and a dot that follows your aim. Record the exact launch error or missing-pose message if this fails. **VR · контроллеры** tests controllers separately.
4. Pinch the chat whose full name matches the terminal. Open your fingers, then pinch **↑ Раньше** and **↓ Позже**. Check that the visible line numbers change in both directions.
5. Pinch the keyboard to enter a fresh marker such as `hand check 731`. Check the selected title and draft, then pinch **Отправить** once.
6. Confirm the marker appears as a user message in both VR history and that exact Windows Orca tab. If Orca queued the message, wait and pinch **Обновить**. Exit VR and press Ctrl+C in the terminal.

**Verification boundary.** PowerShell 7.7.1 on macOS ran the block above from a registered workspace against a clean public clone. The build, all nine tests, the loopback bridge and the numbered chat fixture passed. The Mac development and preview servers responded on ports 5173 and 4173 respectively. The acceptance launcher rejected an occupied 4173 before creating a chat. In headless Chrome, IWER’s Quest 3 hand joints selected the test chat, scrolled both ways, composed a fresh marker and sent it. An independent Orca transcript read confirmed one matching user message and the agent’s reply. Earlier emulation covered controller selection and rejection of a runtime without the required hand feature.

Windows execution and physical headset testing are pending. The Windows npm and Orca launchers, Chrome startup and the vendor Link, Air Link and SteamVR settings were reviewed only. The Mac check used native Mac Orca and launched Chrome through the emulator harness. [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime)
