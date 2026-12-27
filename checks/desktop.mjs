// Run in a fresh process: no real Orca database, user settings or models.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const desktopEnv = {...process.env}
const root = mkdtempSync(join(tmpdir(), 'profile check '))
process.env.HOME = process.env.USERPROFILE = root
process.env.ORCA_USER_DATA_PATH = join(root,'Orca')
process.env.ORCA_APP_RESOURCES_PATH = join(root,'Orca app','resources')
assert.equal(homedir(),root)
const {desktopPaths,local,launchArgs,pickerArgs,readFocus} = await import('../src/native.ts')
const {cli,db} = desktopPaths(process.platform,root,process.execPath,process.env)
const file = join(root,'Orca','profiles','local-default','profile-state.db')
const workspace = join(root,'work & projects','café')
const w = 'repo::'+workspace
const chat = 'opencode2_test_chat'
mkdirSync(workspace,{recursive:true})
mkdirSync(join(root,'Orca','profiles','local-default'),{recursive:true})

test('packaged launcher, panel identity and one literal workspace argument',()=>{
  const name = {win32:'orca.exe',linux:'orca-ide',darwin:'orca'}[process.platform]
  assert.equal(cli,join(root,'Orca app','resources','bin',name))
  assert.equal(db,file)
  const url=pathToFileURL(join(root,'plugins','3vis3.opencode-profiles','hash','src','native.ts'))
  assert.deepEqual(pickerArgs(url.href),['plugin','open','3vis3.opencode-profiles','--panel','profiles','--json'])
  assert.equal(pickerArgs(import.meta.url)[2],'local.opencode-profiles')
  assert.deepEqual(launchArgs({id:w,path:workspace}),['agent','launch','--agent','opencode2','--surface','chat','--worktree','id:'+w,'--environment','local','--focus','--json'])
})

test('focused tab, remote refusal and missing database',async()=>{
  await assert.rejects(readFocus(file))
  const data = new DatabaseSync(file)
  try {
    data.exec('CREATE TABLE profile_state_document_parts(domain TEXT,part_key TEXT,payload TEXT, PRIMARY KEY(domain,part_key))')
    const put=data.prepare('INSERT OR REPLACE INTO profile_state_document_parts VALUES (?,?,?)')
    const set=(key,val)=>put.run('workspaceSession',JSON.stringify(key),JSON.stringify(val))
    set(['activeWorkspaceExecutionHostId'],'local')
    set(['activeWorktreeId'],w)
    set(['activeGroupIdByWorktree',w],'right')
    set(['tabGroups',w],[{id:'left',activeTabId:'other'},{id:'right',activeTabId:'tab'}])
    const tab={id:'tab',groupId:'right',contentType:'agent-session',agentSessionAgent:'opencode2',executionHostId:'local',entityId:chat}
    set(['unifiedTabs',w],[tab])
    assert.equal((await readFocus(file)).chat,chat)
    assert.equal((await local.focus(new AbortController().signal)).w,w)
    for (const changed of [{executionHostId:'server'},{agentSessionAgent:'codex'},{groupId:'left'}]) {
      set(['unifiedTabs',w],[{...tab,...changed}])
      assert.equal((await readFocus(file)).chat,null)
    }
    set(['activeWorkspaceExecutionHostId'],'server')
    assert.equal(await readFocus(file),undefined)
  } finally { data.close() }
})

test('worker and companion exchange per-chat preferences; Plan and children are protected',async()=>{
  process.env.ORCA_AGENT_SESSION_ID=chat
  process.env.ORCA_STRUCTURED_SESSION='1'
  const {default:companion}=await import('../companion/orca-profiles.js')
  let prompt
  const session={time:{},agent:'build'}
  await companion.setup({location:{directory:workspace},agent:{get:async()=>({mode:'primary'})},
    session:{hook:async(type,fn)=>{assert.equal(type,'prompt');prompt=fn},
      get:async()=>session,switchAgent:async({agent})=>{session.agent=agent}}})
  const send=()=>prompt({sessionID:'test'})
  local.save(chat,workspace,'assistant')
  session.parentID='parent'
  await send()
  assert.equal(session.agent,'build')
  delete session.parentID
  await send()
  assert.equal(session.agent,'assistant')
  assert.equal(local.get(chat).applied.revision,local.get(chat).choice.revision)
  session.agent='plan'
  await send()
  assert.equal(local.get(chat).applied.agent,'plan')
  local.save(chat,root,'assistant')
  session.agent='build'
  await send()
  assert.equal(session.agent,'build')
})

test('render the shipped sidebar, select by keyboard and refresh after a tab change',()=>{
  const browser = {darwin:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    win32:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',linux:'/usr/bin/google-chrome'}[process.platform]
  const html=readFileSync(new URL('../src/picker.html',import.meta.url),'utf8')
  const stub=`<script>
    let selected='build', generation=1, changed
    window.orca={plugin:{
      on:(name,fn)=>{if(name==='profiles.changed') changed=fn},
      request:async(name,body)=>{
        if(name==='profiles.list') return {ids:['build','plan'],current:true,generation,selected}
        if(name!=='profiles.select'||body.generation!==generation) throw Error('unexpected request')
        selected=body.name
        return true
      }
    }}
    window.onload=async()=>{
      const tick=()=>new Promise(done=>setTimeout(done,10))
      const buttons=()=>document.querySelectorAll('div button')
      await tick()
      if(buttons().length!==3) throw Error('missing choices')
      buttons()[0].focus()
      buttons()[0].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))
      if(document.activeElement!==buttons()[1]) throw Error('focus')
      document.activeElement.click()
      await tick()
      if(selected!=='plan'||buttons()[1].getAttribute('aria-pressed')!=='true') throw Error('selection')
      selected='Orca default';generation++;changed()
      await tick()
      if(buttons()[2].getAttribute('aria-pressed')!=='true') throw Error('refresh')
      document.body.dataset.result='passed'
    }
  </script>`
  const target=join(root,'panel.html')
  writeFileSync(target,html.replace('<script type="module">',stub+'<script type="module">'))
  const dom=execFileSync(browser,['--headless','--no-first-run','--disable-background-networking',
    '--user-data-dir='+join(root,'browser'),'--virtual-time-budget=2000','--dump-dom',pathToFileURL(target).href],
    {timeout:30000,encoding:'utf8',env:desktopEnv,stdio:['ignore','pipe','pipe']})
  assert.match(dom,/<body data-result="passed">/)
})

test.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}))
