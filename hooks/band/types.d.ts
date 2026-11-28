export type Band = {
  cost?: number
  tokens?: number
  turns?: number
  busyMs?: number
  tests?: 'Passed' | 'Failed' | 'Code changed since test'
  reused: string[]
  created: string[]
  details: boolean
}

declare module 'claude-code' {
  interface PluginState {
    agentkit: { band: Band }
  }
}
