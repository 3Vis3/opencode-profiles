# Profiles for OpenCode

Switch the OpenCode agent in your current Orca chat without losing the conversation. Use **＋ Chat** to open a fresh native chat in the same workspace with your chosen agent.

![The profile picker with a custom Assistant agent selected](images/cover.png)

**Orca Desktop 1.4.323+ · OpenCode 2 · default local Orca profile.** On macOS the status bar opens the dropdown shown above. On Windows and Linux it opens a themed picker in the right sidebar. You can also open **Profiles for OpenCode** directly from the sidebar on any platform.

Windows and Linux support is in preview. Automated checks exercise the sidebar with a simulated host, SQLite tab selection and the companion. Live chat switching has been tested on macOS with Orca 1.4.323 and OpenCode 2.6.7. Use a native local installation of both apps; WSL and remote execution are unsupported.

## Install v0.5.0

This community plugin has two parts. The Orca worker draws the picker. The OpenCode companion applies your selection on the next message. Both run locally with your user account's permissions. **Upgrading from v0.4.2?** The companion is unchanged. Keep your Profile order and update the existing Orca plugin.

**1. Install the companion.** Download [orca-profiles.js](https://github.com/3Vis3/opencode-profiles/releases/download/v0.5.0/orca-profiles.js) and [review the code](companion/orca-profiles.js). From the folder containing the download, follow the instructions for your OS.

**macOS or Linux** (with `shasum` or `sha256sum`):

```sh
verify() {
  if command -v sha256sum >/dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi
}
printf '%s\n' '96dfb897610751b717b04c58b1d30a4a661c1e500488cc87a3e8fa6e856400b2  orca-profiles.js' | verify &&
  mkdir -p "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins" &&
  cp -i orca-profiles.js "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/orca-profiles.js"
```

**Windows** (PowerShell):

```powershell
$hash = '96dfb897610751b717b04c58b1d30a4a661c1e500488cc87a3e8fa6e856400b2'
if ((Get-FileHash .\orca-profiles.js -Algorithm SHA256).Hash -ne $hash) { throw 'Checksum mismatch' }
$config = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $HOME '.config' }
$folder = Join-Path $config 'opencode\plugins'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Copy-Item .\orca-profiles.js -Destination $folder -Confirm
```

If you customized your OpenCode configuration directory, use its `plugins` folder instead.

**2. Install the Orca plugin.** In Orca's plugin settings, install from `https://github.com/3Vis3/opencode-profiles/releases/tag/v0.5.0`. Or run `orca plugin install 3Vis3/opencode-profiles@v0.5.0` on macOS or Windows, or `orca-ide plugin install 3Vis3/opencode-profiles@v0.5.0` on Linux.

Review the trusted worker, workspace access and settings permissions. If the CLI asks for approval, use the confirmation command it prints once you are comfortable with the code. Install only one copy of the Orca worker.

**3. Add your agents.** Open **Settings → Plugins → Profiles for OpenCode → Profile order**. The default is `build, plan`. Add the IDs of primary agents you already have, for example `assistant, build, plan`. The custom profiles in the screenshot are examples. The plugin does not create agents or install models.

## Try it

Open a local OpenCode 2 chat. Click **Orca default ▾** at the bottom left, choose an agent, then send your next message in that same chat. If the controls are hidden, turn on **View → Appearance → Show Status Bar**.

* **Next: Assistant** means the choice is pending. **Assistant** means OpenCode confirmed the agent when a prompt started. A running turn keeps its original agent.
* **Orca default** releases the override on the next ordinary prompt. When resetting an applied choice, the companion requests Build unless the session is in Plan. To leave Plan, switch the native composer back to Build first. Orca still controls model and effort.
* **＋ Chat** opens a blank native chat with the current choice. From another tab, use **New: …** to pick the profile for a new chat. The plugin sends no messages.

If **Next:** stays visible after sending, check the companion location, the agent ID and the workspace. Try a fresh local chat to pick up the companion. Remote hosts, alternative Orca profiles and subagent chats are outside this release. Updates to the Orca worker do not update the companion automatically.

## Access and removal

The [worker](src/worker.ts) uses workspace metadata and plugin settings. It opens the [sidebar](src/picker.html) or the macOS AppKit menu and starts chats with Orca's bundled CLI. To identify the focused tab, it [queries](src/native.ts) Orca's `profiles/local-default/profile-state.db` in read-only mode, using the system SQLite command on macOS and the worker runtime's SQLite module elsewhere. This internal schema may change after Orca updates. The worker checks focus again before saving.

The companion uses OpenCode's prompt hook and `switchAgent`. The two components exchange workspace paths, agent IDs, session IDs and selection timestamps in `~/.local/state/orca-profiles/`. Neither component reads conversation text or sends telemetry.

To uninstall, reset any overrides first, uninstall the Orca plugin in Settings, and move `orca-profiles.js` out of OpenCode's plugins folder. You can then remove the local `orca-profiles` state directory.

## Checks

From the repository root, run `orca plugin validate .`, `orca plugin check .` and `orca plugin test .` (use `orca-ide` on Linux). For TypeScript tooling, generate local definitions with `orca plugin types .` before running `tsc --noEmit`. Run `node --test checks/desktop.mjs` with Node 24 and Chrome in its standard location for the platform checks.

Free for personal and professional use under the [Free Use License](LICENSE).
