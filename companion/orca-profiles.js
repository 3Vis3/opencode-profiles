// OpenCode 2 server plugin. Orca gives each native ACP process its own chat ID.
import { readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'

function read(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}

export default {
  id: 'orca-profiles',
  async setup(ctx) {
    const id = process.env.ORCA_AGENT_SESSION_ID
    if (process.env.ORCA_STRUCTURED_SESSION !== '1' || !id || !/^[\w-]{1,110}$/.test(id)) return
    const base = `${homedir()}/.local/state/orca-profiles/${id}`
    const location = realpathSync(ctx.location.directory)
    await ctx.session.hook('prompt', async ({ sessionID }) => {
      const intent = read(base + '.json')
      if (!intent || realpathSync(intent.workspace) !== location) return
      const session = await ctx.session.get({ sessionID })
      if (session.parentID || session.time.busy > (session.time.idle || 0)) return

      const previous = read(base + '.applied')
      if (!intent.agent && (!previous || previous.sessionID !== sessionID || previous.revision === intent.revision)) return
      const requested = intent.agent || 'build'
      if (!/^[a-zA-Z0-9_][\w-]*(\/[\w-]+)*$/.test(requested)) throw Error('Invalid Orca profile')
      // Only the native composer may take a session out of Plan.
      const agent = session.agent === 'plan' ? 'plan' : requested
      if (agent !== session.agent) {
        const profile = await ctx.agent.get({agentID: agent})
        if (!profile || profile.hidden || profile.mode === 'subagent') {
          throw Error('Choose an installed primary OpenCode profile in the Orca status bar.')
        }
        await ctx.session.switchAgent({sessionID, agent})
        if ((await ctx.session.get({sessionID})).agent !== agent) throw Error('Profile switch was not confirmed')
      }
      const tmp = base + `.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify({agent, requested, sessionID, revision: intent.revision}), {mode: 0o600})
      renameSync(tmp, base + '.applied')
    })
  }
}
