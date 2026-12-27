import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import {launchId, type Bridge, type Choice} from './native'

test('validates profile IDs and removes duplicates', () => {
  for (const value of ['build;exit', 'a, --auto', '$(pwd)', 'a,b c', 'p\nx', '', '../x', 'a|b', 'a,'.repeat(3)]) {
    assert.deepEqual(main.profiles(value), [])
  }
  assert.deepEqual(main.profiles('assistant, team/review, assistant'), ['assistant', 'team/review'])
})

test('only accepts a confirmed chat, never a fallback terminal or malformed id',()=>{
  const result = (kind:string,sessionId:string) => ({ok:true,result:{outcome:{kind,sessionId}}})
  assert.equal(launchId(result('structured','chat_1')),'chat_1')
  assert.throws(()=>launchId(result('terminal','session')))
  assert.throws(()=>launchId(result('structured','../escape')))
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
