# Orca VR

Orca VR is a local Three.js scene for Orca agents and bot chats. Use a mouse on desktop; no headset is required.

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

Run the bridge and a WebXR-capable desktop browser on the Windows PC connected to the headset. Open the printed loopback URL there. A browser running inside a standalone headset resolves loopback to the headset itself. In a Windows Orca terminal, use the native `orca.exe` launcher. The CLI must support `agent list`, `agent read` and `agent send`.

Choose **VR · руки**. Point either hand until a colored dot lands on a control, then bring your thumb and index finger together. Open your fingers between presses. The in-headset directory lists local Orca agent chats, with workspace and a short identifier to distinguish repeated titles. Pinch a row to read the latest 100 entries. **Раньше** and **Позже** scroll the loaded text. Orca flags a limited history when it omits content.

The keyboard supports English, Russian, numbers and punctuation. **Отправить** submits the draft to that chat as a user message. A busy chat can queue it. **Обновить** rereads the chat after a queued message or agent reply arrives. If the send outcome is uncertain, check the transcript before retrying.

### Hand-tracking support

| Layer | What the hand mode requires |
| --- | --- |
| WebXR | An immersive VR session that grants the required `hand-tracking` feature, an input source with `XRHand`, valid thumb and index tip poses, and a target ray. An unsupported session shows a launch error. Missing poses show a tracking message inside VR. [WebXR Hand Input specification](https://www.w3.org/TR/webxr-hand-input-1/) |
| Windows OpenXR runtime and browser | The active runtime must provide articulated hands. Chromium’s OpenXR implementation checks for `XR_EXT_hand_tracking` plus a targeting extension from its supported set. A headset or controller appearing in SteamVR alone cannot establish browser hand support. [Khronos extension](https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_EXT_hand_tracking.html) · [Chromium feature check](https://chromium.googlesource.com/chromium/src/+/main/device/vr/openxr/openxr_hand_tracker.cc) |
| PS VR2 + SteamVR on PC | Sony documents the PC adapter, SteamVR and Sense controller pairing. Its PC setup does not document a controller-free WebXR hand-joint path. Treat bare hands on the stock setup as unconfirmed. **VR · контроллеры** explicitly starts a separate tracked-pointer session with trigger selection. [Sony PC setup](https://www.playstation.com/en-us/support/hardware/pc-ps-vr2-set-up/) |
| Quest over PC Link | Meta lists Quest 2, Pro and 3 as supported PC devices for its native OpenXR hands sample. Enable hand tracking on the headset, connect Link, set Meta Horizon Link as the active OpenXR runtime under **Settings → General**, and enable **Developer Runtime Features** under **Settings → Developer**. Browser support on a particular PC still needs the hand-mode check below. [Meta PC sample](https://github.com/meta-quest/Meta-OpenXR-SDK/tree/main/Samples/XrSamples/XrHandsAndControllers) · [Link setup](https://developers.meta.com/horizon/documentation/unity/unity-link/) |

### Headset acceptance

1. On Windows update this checkout to the current `main`, start Orca, and create a **new Codex chat** in the workspace. Name it **🧪 VR Hand Check**. Send it this fixture: “Print the numbers 1 through 15 on separate lines. Use no tools.” Wait for the numbers to appear.
2. In the checkout’s Windows Orca terminal, run `npm ci` and `npm run dev`. Connect the headset, start its PC runtime and open the printed loopback URL in desktop Chrome. Record the headset, active runtime and browser version.
3. Choose **VR · руки**, grant the VR permission and put the controllers aside. Raise an open hand and aim at the panel. Expect **Руки: 1** or **Руки: 2** and a moving dot. If session entry fails, record the browser error. If the session opens without poses, record the in-headset status. Either result leaves hand acceptance open.
4. Pinch the dedicated test chat. Confirm the numbered history, pinch **↑ Раньше**, then **↓ Позже**, and check that different numbers appear. Pinch the keyboard to compose a fresh marker such as `hand check 731`. Verify the selected chat title and draft, then pinch **Отправить** once.
5. Confirm that the same marker appears as a user message in the headset history and in that exact Windows Orca chat tab. For a queued send, wait for admission to the transcript and pinch **Обновить**. Record hand mode as passed only after both views show the marker. To check Sense controllers separately, exit VR and choose **VR · контроллеры**.

**Verification to date.** On macOS, headless Chrome with IWER’s emulated Quest 3 hand joints selected a dedicated real Orca chat, scrolled both ways, composed a fresh marker and sent it. Orca’s independent transcript read showed the user message and the agent’s subsequent reply. Emulated controller selection and rejection of a runtime without the required hand feature were also exercised. Physical headset, Windows browser and Windows Orca acceptance remain open. [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime)
