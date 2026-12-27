import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { env } from 'node:process'
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'

const data = env.ORCA_USER_DATA_PATH || `${homedir()}/Library/Application Support/Orca`
const db = `${data}/profiles/local-default/profile-state.db`
const state = `${homedir()}/.local/state/orca-profiles`
const cli = '/Applications/Orca.app/Contents/Resources/bin/orca'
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
  return new Promise((resolve,reject) => execFile(path,args,{timeout,signal,encoding:'utf8'},(err,out) =>
    err ? reject(new Error('Local Orca request failed. Check your tabs before retrying.')) : resolve(out)))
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
export const local:Bridge = {
  async focus(signal) {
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
    const selector = /^(identity|folder):/.test(workspace.id) ? workspace.id : 'id:'+workspace.id
    const args = ['agent','launch','--agent','opencode2','--surface','chat','--worktree',selector,
      '--environment','local','--focus','--json']
    return launchId(JSON.parse(await run(cli,args,signal,20000)))
  }
}
