/** @jsxImportSource @opentui/solid */
import { For, createMemo } from 'solid-js';
import { Plugin } from '@opencode/plugin/tui';
import { statsColumns } from '../band/stats.mjs';
import { sessionStats } from './session-stats.mjs';

export default Plugin.define({
  id: 'agentkit',
  setup(context) {
    return context.ui.slot({
      append: 'session.composer.top',
      render: props => {
        const columns = createMemo(() => statsColumns(sessionStats(
          context.data.session.get(props.sessionID),
          context.data.session.message.list(props.sessionID),
        )));
        return (
          <box flexDirection="row" flexWrap="wrap" columnGap={2}>
            <For each={columns()}>
              {column => <text fg={context.theme.text.base}>{column.label} {column.value}</text>}
            </For>
          </box>
        );
      },
    });
  },
});
