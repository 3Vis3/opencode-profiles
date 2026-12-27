import type { OrcaWorkerApi } from 'orca/worker'
import { execFile } from 'node:child_process'
import { menuScript } from './menu'
import { local, stamp, type Bridge, type Focus } from './native'

// Only primary agent IDs, never commands or paths.
export function profiles(raw: unknown): string[] {
  if (typeof raw !== 'string') return []
  const names = raw.split(',').map(name => name.trim())
  if (names.some(name => name.length > 48 || !/^[a-zA-Z0-9_][\w-]*(\/[\w-]+)*$/.test(name))) return []
  return [...new Set(names)]
}

const label = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)

type Picker = (ids: string[], selected: string, signal: AbortSignal) => Promise<number>

const showMenu: Picker = (ids, selected, signal) => new Promise((resolve, reject) => {
  execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', menuScript, selected, ...ids],
    {timeout: 28000, signal, encoding: 'utf8'}, (error, output) => {
      if (error) reject(error)
      else resolve(/^\d+$/.test(output.trim()) ? Number(output.trim()) : -1)
    })
})

export default function activate(orca: OrcaWorkerApi) {
  return register(orca, showMenu)
}

let timer: ReturnType<typeof setInterval> | undefined
export function deactivate() { clearInterval(timer) }
const reset = 'Orca default'
export async function register(orca: OrcaWorkerApi, pick: Picker, bridge:Bridge = local) {
  let selected = ''
  let starting = false
  let choosing = false
  let active: Focus | undefined
  let lastStamp = '', shown = '', refreshing = false
  const background = new AbortController()
  async function refresh(force=true) {
    if (!force && (refreshing || starting || choosing)) return
    const current = bridge===local ? stamp(active?.chat) : ''
    if (!force && lastStamp===current) return
    refreshing = true
    try {
      const focus = await bridge.focus(background.signal)
      if (!force && (starting || choosing)) return
      active = focus
      lastStamp = current
      await display()
    } finally { refreshing = false }
  }
  async function display() {
    const ids = profiles(await orca.settings.get('profiles'))
    if (!ids.includes(selected)) selected = ids[0] ?? ''
    const {choice,applied} = active?.chat ? bridge.get(active.chat) : {}
    const confirmed = choice && choice.revision===applied?.revision
    const pending = choice?.agent && !confirmed
    const text = !selected ? 'Check profiles' : active?.chat
      ? !choice?.agent ? 'Orca default ▾' : `${pending?'Next: ':''}${label(confirmed ? applied.agent : choice.agent)} ▾`
      : `New: ${label(selected)} ▾`
    const next = choice?.agent && ids.includes(choice.agent) ? choice.agent : selected
    const key = JSON.stringify([text,next,active?.chat])
    if (key===shown) return
    await orca.host.call('statusBar.update', {
      id: 'profile', text,
      tooltip: selected ? (active?.chat
        ? `Choose this chat’s profile for the next message. Native Plan takes priority.${confirmed ? ' Last confirmed: '+label(applied.agent)+'.' : ''}`
        : 'Choose a profile for a new native OpenCode chat.')
        : 'Set comma-separated agent IDs in Settings → Plugins → Profiles for OpenCode.',
      tone: selected ? 'accent' : 'warning'
    })
    await orca.host.call('statusBar.update',{id:'start',tooltip:`Open a native OpenCode chat with ${label(next)}. No prompt is sent.`})
    shown = key
  }
  async function target(signal:AbortSignal) {
    const context = await orca.host.call('workspace.readContext', {})
    const {workspaces} = await orca.host.call('workspace.list', {})
    const ws = workspaces.find(w=>w.id===context?.workspaceId)
    if (!ws || (ws.hostId!=='local' && ws.hostId!==null)) throw Error('Choose a local workspace.')
    const focus = await bridge.focus(signal)
    if (!focus || !(ws.id===focus.w || (focus.alias && ws.id==='identity:'+focus.alias)))
      throw Error('Workspace focus is changing. Wait a moment and try again.')
    return {ws,chat:focus.chat}
  }
  orca.settings.onDidChange(() => { void refresh().catch(() => orca.log('Could not refresh profile list')) })
  orca.commands.register('profiles.choose', async (_, {signal}) => {
    if (choosing || starting) return
    choosing = true
    try {
      const ids = profiles(await orca.settings.get('profiles'))
      if (!ids.length) return 'Check the profile list in plugin settings.'
      const {ws, chat} = await target(signal)
      const options = chat ? [...ids, reset] : ids
      const index = await pick(options,chat ? bridge.get(chat).choice?.agent || reset : selected, signal)
      const name = options[index]
      if (signal.aborted || !name) return
      if (name!==reset && !profiles(await orca.settings.get('profiles')).includes(name)) return
      const again = await target(signal)
      if (again.chat!==chat || again.ws.id!==ws.id || signal.aborted) return
      if (chat) bridge.save(chat,ws.path,name===reset ? '' : name)
      selected = name===reset ? ids[0] : name
      await refresh()
    } catch (error) {
      if (!signal.aborted) {
        orca.log(`Profile menu failed: ${String(error).trim().split('\n').at(-1)?.slice(0, 240)}`)
        // The status bar only shows failures for rejected commands.
        throw new Error('Could not select the profile. Check the focused local workspace and plugin log.')
      }
    } finally {
      choosing = false
    }
  })
  orca.commands.register('profiles.start', async (_, { signal }) => {
    if (starting || choosing) return
    starting = true
    try {
      const {ws,chat} = await target(signal)
      const id = (chat && bridge.get(chat).choice?.agent) || selected
      if (!id || !profiles(await orca.settings.get('profiles')).includes(id)) return 'Check the profile list in plugin settings.'
      if (signal.aborted) return
      const created = await bridge.create(ws,signal)
      if (created===chat) throw Error('Orca did not open a new chat.')
      bridge.save(created,ws.path,id)
      selected = id
      await refresh()
    } finally {
      starting = false
    }
  })
  if (bridge===local) {
    deactivate()
    timer = setInterval(()=>void refresh(false).catch(()=>{lastStamp=''}),1200)
  }
  await refresh().catch(()=>display())
}
