import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'
import { addedLines, callsIn, defsIn, GREP_DEFS, inProject, isCode, isSource, isTestCommand, parseDefinitionScan } from './evidence'
import { statsColumns } from './stats.mjs'
import { showEvals } from './evals-enabled.ts'

import type { Band } from './types'

const EMPTY: Band = { reused: [], created: [], details: false }
const band = atom({ plugin: 'agentkit', key: 'band' } as const, EMPTY)
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

async function scanDefinitions($: EngineInterface, root: string): Promise<Map<string, string> | undefined> {
  const result = await $.process.run(['git', 'grep', '--untracked', '-nE', GREP_DEFS], { cwd: root }).catch(() => undefined)
  return result ? parseDefinitionScan(result.exitCode, result.stdout) : undefined
}

type DefinitionIndex = { session: string; root: string; definitions?: Map<string, string> }

async function definitionIndex($: EngineInterface, cached?: DefinitionIndex): Promise<DefinitionIndex> {
  const session = await $.session.id()
  const repo = await $.session.repo().catch(() => null)
  const root = repo?.root ?? await $.session.cwd()
  if (cached?.session === session && cached.root === root && cached.definitions) return cached
  return { session, root, definitions: await scanDefinitions($, root) }
}

async function openDashboard($: EngineInterface) {
  const root = $.plugin.root
  const result = await $.process.run(['node', `${root}/hooks/telemetry/dashboard.mjs`, '--open'],
    { cwd: root, timeoutMs: 10_000 }).catch(() => undefined)
  if (result?.exitCode !== 0) await $.ui.toast('Could not open the Agentkit dashboard.')
}

export const register: Register = (on) => {
  let known: DefinitionIndex | undefined

  on('session.start', async ($, event, next) => {
    known = await definitionIndex($)
    return next(event)
  })

  on('command.run', { command: ['clear', 'resume', 'branch'] }, async ($, event, next) => {
    const session = await $.session.id()
    const result = await next(event)
    const nextSession = await $.session.id().catch(() => session)
    if (nextSession !== session) {
      await update($, band, state => ({ ...EMPTY, details: state.details })).catch(() => undefined)
      known = await definitionIndex($)
    }
    return result
  }).catch(($, event, next) => next(event))

  on('tool.call', async ($, event, next) => {
    if (event.tool === 'Bash') {
      const result = await next(event)
      if (result.deny === undefined && isTestCommand(event.command)) {
        await update($, band, (state): Band => ({ ...state, tests: result.isError ? 'Failed' : 'Passed' })).catch(() => undefined)
      }
      return result
    }
    if (event.tool !== 'Edit' && event.tool !== 'Write') return next(event)

    const file = event.file_path
    const repo = await $.session.repo().catch(() => null)
    const root = repo?.root ?? (await $.session.cwd())
    if (!inProject(file, root) || !isCode(file)) return next(event)
    const before = event.tool === 'Write' ? await $.fs.read(file).catch(() => '') : event.old_string
    const after = event.tool === 'Write' ? event.content : event.new_string
    known = await definitionIndex($, known)
    const definitions = known.definitions
    const result = await next(event)
    if (result.deny !== undefined || result.isError) return result

    const names = isSource(file) ? defsIn(file, after) : []
    const old = defsIn(file, before)
    const created = definitions ? names.filter(name => !old.includes(name) && !definitions.has(name)) : []
    const reused = definitions && isSource(file) ? callsIn(addedLines(before, after), definitions, names) : []
    await update($, band, (state): Band => ({
      ...state,
      reused: union(state.reused, reused),
      created: union(state.created, created),
      tests: state.tests ? 'Code changed since test' : undefined,
    })).catch(() => undefined)
    if (isSource(file)) known = undefined
    return result
  }).catch(($, event, next) => next(event))

  on('turn.complete', async ($, event, next) => {
    const usage = event.usage
    const tokens = usage
      ? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)
      : undefined
    const mainTurn = event.agentId === undefined
    const sessionUsage = mainTurn ? await $.session.usage().catch(() => undefined) : undefined
    const turns = mainTurn ? await $.session.turns().catch(() => undefined) : undefined
    await update($, band, state => ({
      ...state,
      cost: sessionUsage?.cost?.usd ?? state.cost,
      turns: turns ?? state.turns,
      tokens: tokens === undefined ? state.tokens : (state.tokens ?? 0) + tokens,
      busyMs: mainTurn ? (state.busyMs ?? 0) + event.durationMs : state.busyMs,
    })).catch(() => undefined)
    return next(event)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, event, next) => {
    if (event.props.hasSurvey || !['terminal', 'desktop'].includes(event.surface)) return next(event)
    const below = await next(event).catch(() => undefined)

    const state = await read($, band)
    const { Box, Text, Button } = $.ui.resolve(event)
    const columns = statsColumns({ ...state, reused: state.reused.length, created: state.created.length })
    const compact = columns.filter(column => column.value !== 'Unavailable').map(column => column.value).join(' · ')
    const cells = event.props.bodyColumns
    const narrow = event.surface === 'terminal' && cells < 84
    const content = (
      <Box flexDirection="column" width={event.surface === 'terminal' ? cells : undefined}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Text bold>Agentkit</Text>
          {!state.details && !narrow && compact && <Text dimColor wrap="truncate-end">{compact}</Text>}
          <Box flexGrow={1} />
          <Button key="audit" plain label="Audit" onPress={() => $.command.run({ command: 'agentkit:audit' })} />
          <Button key="dashboard" plain label="Dashboard" onPress={() => openDashboard($)} />
          {showEvals && <Button key="evals" plain label="Evals" onPress={() => $.command.run({ command: 'agentkit:evals' })} />}
          <Button key="details" plain label={state.details ? 'Compact' : 'Details'}
            onPress={() => update($, band, current => ({ ...current, details: !current.details }))} />
        </Box>
        {!state.details && narrow && compact && <Text dimColor wrap="truncate-end">{compact}</Text>}
        {state.details && (
          <Box flexDirection={narrow ? 'column' : 'row'} gap={narrow ? 0 : 2}>
            {columns.map(({ key, label, value }) => (
              <Box key={key} flexDirection={narrow ? 'row' : 'column'} gap={narrow ? 1 : 0} flexGrow={1}>
                <Text dimColor>{label}</Text>
                <Text bold color={key === 'tests' && value === 'Failed' ? 'error' : undefined}>{value}</Text>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    )
    return below ? <Box flexDirection="column">{content}{below}</Box> : content
  })
}
