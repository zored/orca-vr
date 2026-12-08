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
