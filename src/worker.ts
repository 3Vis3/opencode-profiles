import type { OrcaWorkerApi } from 'orca/worker'
import { execFile } from 'node:child_process'
import { platform } from 'node:process'
import { menuScript } from './menu.ts'
import { local, openPicker, stamp, type Bridge, type Focus } from './native.ts'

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
  return register(orca, platform==='darwin' ? showMenu : undefined)
}

let timer: ReturnType<typeof setInterval> | undefined
export function deactivate() { clearInterval(timer) }
const reset = 'Orca default'
export async function register(orca: OrcaWorkerApi, pick: Picker | undefined, bridge:Bridge = local) {
  let selected = ''
  let starting = false
  let choosing = false
  let active: Focus | undefined
  let lastStamp = '', shown = '', refreshing = false
  let generation = 0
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
    const key = JSON.stringify([text,next,active?.chat,active?.w,ids])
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
    generation++
    orca.panels.post('profiles.changed')
  }
  async function apply(name:string, previous:Awaited<ReturnType<typeof target>>, signal:AbortSignal) {
    const ids = profiles(await orca.settings.get('profiles'))
    if (!ids.length || !(ids.includes(name) || (name===reset && previous.chat))) return false
    const {ws,chat} = await target(signal)
    if (previous.chat!==chat || previous.ws.id!==ws.id || signal.aborted) return false
    if (chat) bridge.save(chat,ws.path,name===reset ? '' : name)
    selected = name===reset ? ids[0] : name
    await refresh()
    return true
  }
  // A panel can stay open across chat changes. Bind each rendered list to
  // its exact target; never let a stale click modify a newly focused chat.
  let rendered: {generation:number; target:Awaited<ReturnType<typeof target>>} | undefined
  orca.panels.handle('profiles.list', async (_, {signal}) => {
    await refresh()
    const current = await target(signal)
    if (!active || current.chat!==active.chat ||
        !(current.ws.id===active.w || (active.alias && current.ws.id==='identity:'+active.alias)))
      throw Error('Focus changed')
    const ids = profiles(await orca.settings.get('profiles'))
    const {choice,applied} = current.chat ? bridge.get(current.chat) : {}
    rendered = {generation,target:current}
    return {
      generation, current:!!current.chat, ids,
      selected:current.chat ? choice?.agent || reset : selected,
      confirmed:choice?.agent && choice.revision===applied?.revision ? applied.agent : null
    }
  })
  orca.panels.handle('profiles.select',async (input,{signal})=>{
    if (choosing || starting || !input || typeof input!=='object' || Array.isArray(input) ||
        !rendered || rendered.generation!==generation || input.generation!==generation ||
        typeof input.name!=='string') return false
    choosing = true
    try { return await apply(input.name,rendered.target,signal) }
    finally { choosing = false }
  })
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
      if (!pick) {
        await openPicker(signal)
        orca.panels.post('profiles.changed')
        return
      }
      const previous = await target(signal)
      const {chat} = previous
      const options = chat ? [...ids, reset] : ids
      const index = await pick(options,chat ? bridge.get(chat).choice?.agent || reset : selected, signal)
      const name = options[index]
      if (signal.aborted || !name) return
      await apply(name,previous,signal)
    } catch (error) {
      if (!signal.aborted) {
        orca.log(`Profile menu failed: ${String(error).trim().split('\n').at(-1)?.slice(0, 240)}`)
        // The status bar only shows failures for rejected commands.
        throw new Error('Check the local workspace or open Profiles for OpenCode from the right sidebar.')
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
