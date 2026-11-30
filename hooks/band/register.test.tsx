import { expect, test } from 'claude-code/testing'

const band = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 100, scroll: { offset: 0, bodyRows: 12 }, view: {} },
} as const

test('shows and folds session metrics and dispatches Agentkit commands', async ($, on) => {
  let command: string | undefined
  on('command.run', (_, event) => {
    command = event.command
    return { text: '' }
  })
  const ui = await $.ui.mount({ plugin: 'agentkit', surface: 'terminal', ...band })
  expect(await ui.find({ key: 'audit' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Estimated reuse/ })).toBeUndefined()
  await ui.press({ key: 'details' })
  expect(await ui.find({ type: 'Text', text: /Estimated reuse/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Unavailable/ })).toBeDefined()
  await ui.press({ key: 'audit' })
  expect(command).toBe('agentkit:audit')
  await ui.press({ key: 'evals' })
  expect(command).toBe('agentkit:evals')
  await ui.press({ key: 'details' })
  expect(await ui.find({ type: 'Text', text: /Estimated reuse/ })).toBeUndefined()
  await ui.unmount()
})

test('opens the Agentkit dashboard only when its button is pressed', async ($, on) => {
  const calls: string[][] = []
  on('process.run', (_, event) => {
    calls.push([...event.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'agentkit', surface, ...band })
    expect(calls.length).toBe(surface === 'terminal' ? 0 : 1)
    expect(await ui.find({ key: 'dashboard' })).toBeDefined()
    await ui.press({ key: 'dashboard' })
    expect(calls.at(-1)).toEqual(['node', expect.stringMatching(/\/hooks\/telemetry\/dashboard\.mjs$/), '--open'])
    await ui.unmount()
  }
})

test('captures completed turns and distinguishes tests from test text', async ($, on) => {
  on('session.id', () => ({ value: 'test-session' }))
  on('session.repo', () => ({ value: { root: '/repo' } }) as never)
  on('session.turns', () => ({ value: 2 }))
  on('session.usage', () => ({ value: { cost: { usd: 0.75 } } }) as never)
  on('turn.complete', () => ({ text: '' }))
  on('tool.call', () => ({ result: {}, text: '', isError: false }) as never)

  const ui = await $.ui.mount({ plugin: 'agentkit', surface: 'desktop', ...band })
  await $.turn.complete({
    durationMs: 65000, answer: '',
    usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 500, cache_creation_input_tokens: 100 },
  } as never)
  await ui.press({ key: 'details' })
  expect(await ui.find({ type: 'Text', text: '$0.75' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '1.7k' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '1m 5s' })).toBeDefined()

  for (const command of ['echo pytest', 'make test || true', 'pytest | tee output.log', 'cd api && pytest']) {
    await $.tool.call({ tool: 'Bash', command } as never)
    expect(await ui.find({ type: 'Text', text: 'Passed' })).toBeUndefined()
  }
  await $.tool.call({ tool: 'Bash', command: 'python -m pytest -q' } as never)
  expect(await ui.find({ type: 'Text', text: 'Passed' })).toBeDefined()

  await $.tool.call({
    tool: 'Edit', file_path: '/repo/cart.py', old_string: 'tax = 1', new_string: 'tax = 2', replace_all: false,
  } as never)
  expect(await ui.find({ type: 'Text', text: 'Code changed since test' })).toBeDefined()
  await ui.unmount()
})
