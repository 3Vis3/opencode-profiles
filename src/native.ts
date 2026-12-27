import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { env, platform, execPath, versions } from 'node:process'
import { posix, win32 } from 'node:path'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'

// Orca passes both paths to packaged workers. Electron workers can also
// locate the launcher beside the application executable. Never use PATH:
// "orca" on Linux is often the GNOME screen reader.
export function desktopPaths(os:string, home:string, exe:string, vars:typeof env) {
  if (!['win32','darwin','linux'].includes(os)) throw Error('Unsupported Orca desktop')
  const path = os==='win32' ? win32 : posix
  const config = os==='win32' ? vars.APPDATA || path.join(home,'AppData','Roaming')
    : os==='darwin' ? path.join(home,'Library','Application Support')
    : vars.XDG_CONFIG_HOME || path.join(home,'.config')
  const data = vars.ORCA_USER_DATA_PATH || path.join(config,'Orca')
  const resources = vars.ORCA_APP_RESOURCES_PATH || (os==='darwin'
    ? '/Applications/Orca.app/Contents/Resources'
    : path.join(path.dirname(exe),'resources'))
  const name = os==='win32' ? 'orca.exe' : os==='linux' ? 'orca-ide' : 'orca'
  return {
    db:path.join(data,'profiles','local-default','profile-state.db'),
    cli:path.join(resources,'bin',name)
  }
}
const {db,cli} = desktopPaths(platform,homedir(),execPath,env)
const state = `${homedir()}/.local/state/orca-profiles`
const sessionId = /^[a-zA-Z0-9_-]{1,110}$/
export type Workspace = {id:string; path:string}
export type Focus = { w:string; alias:string | null; chat:string | null }
export type Choice = {agent:string; workspace:string; revision:number}
export type Bridge = {
  focus(signal:AbortSignal):Promise<Focus | undefined>
  get(chat:string): {choice?:Choice; applied?:Choice}
  save(chat:string, workspace:string, agent:string):void
  create(workspace:Workspace, signal:AbortSignal):Promise<string>
}

// Orca 1.4.323 gives workers the workspace, but not its selected chat. Read only
// the current group/tab metadata. Never infer focus from the most recent agent.
export const focusQuery = `
WITH parts AS (SELECT part_key AS k, payload AS p FROM profile_state_document_parts WHERE domain='workspaceSession'),
current AS (
 SELECT json_extract(p,'$') w FROM parts WHERE k=json_array('activeWorktreeId')
 AND (SELECT json_extract(p,'$') FROM parts WHERE k=json_array('activeWorkspaceExecutionHostId'))='local'
),
active AS (
 SELECT w, json_extract(g.value,'$.activeTabId') tab, json_extract(g.value,'$.id') gid FROM current,
 json_each((SELECT p FROM parts WHERE k=json_array('tabGroups',w))) g
 WHERE json_extract(g.value,'$.id')=(SELECT json_extract(p,'$') FROM parts WHERE k=json_array('activeGroupIdByWorktree',w))
)
SELECT w, (SELECT json_extract(payload,'$[0]') FROM profile_state_document_parts
 WHERE domain='worktreeIdentityAliases' AND part_key=json_array('local|'||w)) alias,
 (SELECT json_extract(t.value,'$.entityId') FROM json_each((SELECT p FROM parts WHERE k=json_array('unifiedTabs',w))) t
 WHERE json_extract(t.value,'$.id')=tab AND json_extract(t.value,'$.groupId')=gid
 AND json_extract(t.value,'$.contentType')='agent-session' AND json_extract(t.value,'$.agentSessionAgent')='opencode2'
 AND json_extract(t.value,'$.executionHostId')='local') chat FROM active`

function run(path:string, args:string[], signal:AbortSignal, timeout:number):Promise<string> {
  return new Promise((resolve,reject) => execFile(path,args,{timeout,signal,encoding:'utf8',windowsHide:true},(err,out) =>
    err ? reject(new Error('Local Orca request failed. Check your tabs before retrying.')) : resolve(out)))
}

export async function readFocus(file:string):Promise<Focus | undefined> {
  const connection = versions.bun
    ? new (await import('bun:sqlite')).Database(file,{readonly:true})
    : new (await import('node:sqlite')).DatabaseSync(file,{readOnly:true})
  try {
    const rows = connection.prepare(focusQuery).all() as Focus[]
    const row = rows[0]
    if (rows.length===1 && typeof row.w==='string' &&
        (row.chat===null || (typeof row.chat==='string' && sessionId.test(row.chat)))) return row
  } finally { connection.close() }
}

export function pickerArgs(moduleUrl:string) {
  // Installed modules live in plugins/<publisher.id>/<hash>/src/.
  const key = moduleUrl.match(/\/plugins\/([a-z0-9-]+\.opencode-profiles)\//i)?.[1]
    ?? 'local.opencode-profiles'
  return ['plugin','open',key,'--panel','profiles','--json']
}

export async function openPicker(signal:AbortSignal) {
  const result = await run(cli,pickerArgs(import.meta.url),signal,10000)
  if (!JSON.parse(result).ok) throw Error('Open Profiles for OpenCode from the right sidebar.')
}

function read(path:string) {
  try {return JSON.parse(readFileSync(path,'utf8'))}
  catch (e) {if ((e as {code?:string}).code !== 'ENOENT') throw e}
}
function base(chat:string) {
  if (!sessionId.test(chat)) throw Error('Invalid Orca chat ID')
  return `${state}/${chat}`
}
export function stamp(chat?:string | null) {
  const paths=[db,db+'-wal']
  if(chat) paths.push(base(chat)+'.applied',base(chat)+'.json')
  return paths.map(p=>statSync(p,{throwIfNoEntry:false})?.mtimeMs).join(':')
}
export function launchId(response: any):string {
  const outcome = response?.result?.outcome
  if (!response?.ok || outcome?.kind !== 'structured' || typeof outcome.sessionId !== 'string' || !sessionId.test(outcome.sessionId))
    throw Error('Orca did not confirm a native chat. Check your tabs before retrying.')
  return outcome.sessionId
}
export function launchArgs(workspace:Workspace) {
  const selector = /^(identity|folder):/.test(workspace.id) ? workspace.id : 'id:'+workspace.id
  return ['agent','launch','--agent','opencode2','--surface','chat','--worktree',selector,
    '--environment','local','--focus','--json']
}
export const local:Bridge = {
  async focus(signal) {
    signal.throwIfAborted()
    if (platform!=='darwin') return readFocus(db)
    const rows = JSON.parse((await run('/usr/bin/sqlite3',['-readonly','-init','/dev/null','-json',db,focusQuery],signal,2000)) || '[]')
    if (rows.length===1 && (!rows[0].chat || sessionId.test(rows[0].chat))) return rows[0]
  },
  get(chat) {
    const file=base(chat)
    return {choice:read(file+'.json'),applied:read(file+'.applied')}
  },
  save(chat,workspace,agent) {
    const file=base(chat)
    mkdirSync(state,{recursive:true,mode:0o700})
    writeFileSync(file+'.next',JSON.stringify({agent, workspace, revision: Date.now()}),{mode:0o600})
    renameSync(file+'.next',file+'.json')
  },
  async create(workspace,signal) {
    return launchId(JSON.parse(await run(cli,launchArgs(workspace),signal,20000)))
  }
}
