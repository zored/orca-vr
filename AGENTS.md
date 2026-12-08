# Orca VR

Orca VR is a local spatial interface for Orca. Start with desktop and mouse. Headset input comes later. Work in the existing checkout on `main`; agree on the stack and first implementation slice with Robbo in the coordinator chat.

## Working with Robbo

- Reply in the language of the prompt. Give the recommendation and why first. Distinguish what you checked from what you assume.
- Keep replies to five lines plus a final paragraph: `**TLDR:** <emoji> <status or next decision>` (140 characters max). Use ✅ done, ⏳ running, ⛔ blocked, ❓ decision.
- Name sessions with one emoji and one to four English words. Start Orca workers in the current workspace with Codex, `gpt-6.2-astra`, high effort, standard tier. Stop your workers and dev servers when finished.

## Git

- Reserve the exact paths through Agent Mail before editing. Stage only your paths: `git add -- <paths>`. Leave other changes alone.
- Commit and push only when authorized in this chat. Use `git -C /absolute/repo commit -m <subject> -m <why> -- <paths>`, then `git -C /absolute/repo push`. Subject: subtask key, task key, or current branch, in that order. Release reservations after commit.
- No force push or AI trailers. Do not delete, merge or rebase branches without permission.
- This repo is public. Keep tokens, credentials, private hostnames and IPs, local paths and real Orca chat data out of tracked files. Use invented records for examples.

## Project memory

The shared store lives in Robbo’s checkout of `zored/desktop`, under `ai/memory/`. Use the clone available on this computer. Read its README, then `projects/github.com/zored/orca-vr/project/` and the relevant subdirectory of `features/`. Check `global/` for applicable shared rules if present.

Identify the project by Git origin, not the checkout name. If the store is unavailable, say so; do not start a second copy here. Preserve each decision’s source and conditions. A stack proposal stays a proposal until Robbo chooses it.
