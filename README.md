# Profiles for OpenCode

Switch the OpenCode agent in your current Orca chat without losing the conversation. Use **＋ Chat** to open a fresh native chat in the same workspace with your chosen agent.

![The profile picker with a custom Assistant agent selected](images/cover.png)

**macOS only.** Tested with Orca 1.4.323 in `/Applications`, the default local Orca profile and OpenCode 2.6.7. This independent community plugin has two parts. The Orca worker draws the picker. The OpenCode companion applies your selection on the next message. Both run locally with your user account's permissions.

## Install v0.4.2

**1. Install the companion.** Download [orca-profiles.js](https://github.com/3Vis3/opencode-profiles/releases/download/v0.4.2/orca-profiles.js) and [review the code](companion/orca-profiles.js). From the folder containing the download, run:

```sh
printf '%s\n' '96dfb897610751b717b04c58b1d30a4a661c1e500488cc87a3e8fa6e856400b2  orca-profiles.js' | shasum -a 256 -c - &&
  mkdir -p "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins" &&
  cp -i orca-profiles.js "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/orca-profiles.js"
```

**2. Install the Orca plugin.** In Orca's plugin settings, install from `https://github.com/3Vis3/opencode-profiles/releases/tag/v0.4.2`. Or run:

```sh
orca plugin install 3Vis3/opencode-profiles@v0.4.2
```

Review the trusted worker, workspace access and settings permissions. If the CLI asks for approval, use the confirmation command it prints once you are comfortable with the code. Install only one copy of the Orca worker.

**3. Add your agents.** Open **Settings → Plugins → Profiles for OpenCode → Profile order**. The default is `build, plan`. Add the IDs of primary agents you already have, for example `assistant, build, plan`. The custom profiles in the screenshot are examples. The plugin does not create agents or install models.

## Try it

Open a local OpenCode 2 chat. Click **Orca default ▾** at the bottom left, choose an agent, then send your next message in that same chat. If the controls are hidden, turn on **View → Appearance → Show Status Bar**.

* **Next: Assistant** means the choice is pending. **Assistant** means OpenCode confirmed the agent when a prompt started. A running turn keeps its original agent.
* **Orca default** releases the override on the next ordinary prompt. When resetting an applied choice, the companion requests Build unless the session is in Plan. To leave Plan, switch the native composer back to Build first. Orca still controls model and effort.
* **＋ Chat** opens a blank native chat with the current choice. From another tab, use **New: …** to pick the profile for a new chat. The plugin sends no messages.

If **Next:** stays visible after sending, check the companion location, the agent ID and the workspace. Try a fresh local chat to pick up the companion. Remote hosts, alternative Orca profiles and subagent chats are outside this release. Updates to the Orca worker do not update the companion automatically.

## Access and removal

The [worker](src/worker.ts) uses workspace metadata and plugin settings. It runs an AppKit menu through `osascript` and starts chats with the installed Orca CLI. To identify the focused tab, it [queries](src/native.ts) Orca's `profiles/local-default/profile-state.db` in read-only mode. This internal schema may change after Orca updates. The worker checks focus again before saving.

The companion uses OpenCode's prompt hook and `switchAgent`. The two components exchange workspace paths, agent IDs, session IDs and selection timestamps in `~/.local/state/orca-profiles/`. Neither component reads conversation text or sends telemetry.

To uninstall, reset any overrides first, uninstall the Orca plugin in Settings, and move `orca-profiles.js` out of OpenCode's plugins folder. You can then remove the local `orca-profiles` state directory.

## Checks

From the repository root, run `orca plugin validate .`, `orca plugin check .` and `orca plugin test .`. For TypeScript tooling, generate local definitions with `orca plugin types .` before running `tsc --noEmit`.

Free for personal and professional use under the [Free Use License](LICENSE).
