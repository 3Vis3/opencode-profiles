import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import {desktopPaths, launchId, type Bridge, type Choice} from './native'

test('validates profile IDs and removes duplicates', () => {
  for (const value of ['build;exit', 'a, --auto', '$(pwd)', 'a,b c', 'p\nx', '', '../x', 'a|b', 'a,'.repeat(3)]) {
    assert.deepEqual(main.profiles(value), [])
  }
  assert.deepEqual(main.profiles('assistant, team/review, assistant'), ['assistant', 'team/review'])
})

test('uses packaged launchers and profile paths on all three desktops',()=>{
  const windows = desktopPaths('win32','C:\\Users\\Tester','C:\\Program Files\\Orca\\Orca.exe',{APPDATA:'D:\\Roaming'})
  assert.equal(windows.cli,'C:\\Program Files\\Orca\\resources\\bin\\orca.exe')
  assert.equal(windows.db,'D:\\Roaming\\Orca\\profiles\\local-default\\profile-state.db')
  const linux = desktopPaths('linux','/home/test','/opt/Orca/orca-ide',{XDG_CONFIG_HOME:'/config'})
  assert.equal(linux.cli,'/opt/Orca/resources/bin/orca-ide')
  assert.equal(linux.db,'/config/Orca/profiles/local-default/profile-state.db')
  for(const os of ['linux','darwin']) {
    const paths=desktopPaths(os,'/home/user','/bin/runtime',{ORCA_USER_DATA_PATH:'/custom',ORCA_APP_RESOURCES_PATH:'/mounted/resources'})
    assert.equal(paths.db,'/custom/profiles/local-default/profile-state.db')
    assert.equal(paths.cli,'/mounted/resources/bin/'+(os==='darwin'?'orca':'orca-ide'))
  }
  assert.throws(()=>desktopPaths('unknown','/home','/bin/runtime',{}))
})

test('only accepts a confirmed chat, never a fallback terminal or malformed id',()=>{
  const result = (kind:string,sessionId:string) => ({ok:true,result:{outcome:{kind,sessionId}}})
  assert.equal(launchId(result('structured','chat_1')),'chat_1')
  assert.throws(()=>launchId(result('terminal','session')))
  assert.throws(()=>launchId(result('structured','../escape')))
})
test('sidebar validates selections, chat focus and resets',async()=>{
  const host=mockHost({settings:{profiles:'build, plan'},results:{
    'statusBar.update':{ok:true},
    'workspace.readContext':{workspaceId:'w',displayName:'demo',branch:'main',terminals:[]},
    'workspace.list':{workspaces:[{id:'w',name:'demo',kind:'folder',path:'/demo',branch:null,hostId:'local'}],truncated:false}
  }})
  let chat:string|null='a'
  const saved:Record<string,Choice>={}
  const worker=await mountWorker({default:orca=>main.register(orca,undefined,{
    async focus(){return {w:'w',alias:null,chat}},
    get(id){return {choice:saved[id]}},
    save(id,workspace,agent){saved[id]={workspace,agent,revision:1}},
    async create(){return 'c'}
  })},{host})
  const list=async()=>await worker.request('profiles.list') as {generation:number;current:boolean;selected:string}
  const select=(generation:number,name:string)=>worker.request('profiles.select',{generation,name})
  const first=await list()
  assert.equal(first.selected,'Orca default')
  assert.equal(await select(first.generation,'other'),false)
  chat='b'
  assert.equal(await select(first.generation,'plan'),false)
  const second=await list()
  assert.equal(await select(first.generation,'plan'),false)
  assert.deepEqual(saved,{})
  assert.equal(await select(second.generation,'plan'),true)
  assert.equal(saved.b.agent,'plan')
  assert.equal(await select((await list()).generation,'Orca default'),true)
  assert.equal(saved.b.agent,'')
  chat=null
  const next=await list()
  assert.equal(next.current,false)
  assert.equal(await select(next.generation,'plan'),true)
  await worker.command('profiles.start')
  assert.equal(saved.c.agent,'plan')
  assert.deepEqual(worker.refusals,[])
  await worker.deactivate()
})
for (const scenario of ['local','remote','changed','nochat','reset']) {
  test(`chat routing: ${scenario}`, async () => {
    const hostId = scenario==='remote'?'ssh:server':'local'
    const host = mockHost({settings: {profiles: 'assistant, build'}, results: {
      'statusBar.update': {ok:true},
      'workspace.readContext': {workspaceId:'w',displayName:'demo',branch:'main',terminals:[]},
      'workspace.list': {workspaces:[{id:'w',name:'demo',kind:'folder',path:'/demo',branch:null,hostId}],truncated:false},
    }})
    let current = scenario==='nochat'?null:'a'
    const saved:Record<string,Choice> = {}
    let starts=0
    const bridge:Bridge = {
      async focus(){return {w:'w',alias:null,chat:current}},
      get(chat){return {choice:saved[chat]}},
      save(chat,workspace,agent){saved[chat]={workspace,agent,revision:1}},
      async create(){starts++; return 'new'}
    }
    const choices = [1, scenario==='reset'?2:-1]
    const worker = await mountWorker({default: orca => main.register(orca, async () => {
      if (scenario==='changed') current='b'
      return choices.shift()!
    },bridge)},{host})
    if (scenario==='remote') {
      await assert.rejects(worker.command('profiles.choose'))
      await assert.rejects(worker.command('profiles.start'))
    } else {
      await worker.command('profiles.choose')
      await worker.command('profiles.choose')
      assert.equal(starts,0)
      if (scenario==='local'||scenario==='nochat') await worker.command('profiles.start')
    }
    assert.deepEqual(host.callsOf('terminal.create'), [])
    assert.equal(saved.a?.agent,scenario==='local'?'build':scenario==='reset'?'':undefined)
    assert.equal(saved.b,undefined)
    assert.equal(saved.new?.agent,scenario==='local'||scenario==='nochat'?'build':undefined)
    assert.equal(starts,saved.new?1:0)
    assert.deepEqual(worker.refusals, [])
    await worker.deactivate()
  })
}
