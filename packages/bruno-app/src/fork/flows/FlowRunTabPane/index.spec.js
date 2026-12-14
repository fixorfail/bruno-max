import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import flowsReducer from 'fork/flows/slice';
import themes from 'themes/index';
import FlowRunTabPane from './index';

/**
 * 002 §10 — a run read from its own directory. The graph and the step pane have specs of their own;
 * what is pinned here is what this pane hands them, which is the whole of what it adds.
 */
jest.mock('../FlowTabPane/FlowGraph', () => ({ description, nodeStates, onSelectStep }) => (
  <div data-testid="graph" data-states={JSON.stringify(nodeStates)}>
    {description.nodes.map((node) => (
      <button key={node.id} type="button" data-testid={`node-${node.id}`} onClick={() => onSelectStep(node.id)}>
        {node.id}
      </button>
    ))}
  </div>
));
jest.mock('../FlowTabPane/StepDetail', () => ({ stepId, scopeRoot, runDir }) => (
  <div data-testid="detail" data-step={stepId} data-scope-root={scopeRoot} data-run-dir={runDir} />
));

const theme = themes.dark || Object.values(themes)[0];

const RUN_DIR = '/downloads/build-812/.bruno-runs/20260816-a1b2/checkout-1';

const stored = (extra) => ({
  runId: 'run-1',
  dir: RUN_DIR,
  state: 'complete',
  status: 'failed',
  summary: { total: 2, passed: 1, failed: 1, skipped: 0, cancelled: 0 },
  result: {
    duration: 1800,
    iterations: [
      {
        index: 0,
        status: 'failed',
        steps: [
          { id: 'login', status: 'success' },
          { id: 'pay', status: 'failed' }
        ]
      }
    ]
  },
  capturedSteps: ['login', 'pay'],
  description: { name: 'Checkout', nodes: [{ id: 'login' }, { id: 'pay' }], edges: [] },
  origin: { host: 'ci-7', environment: 'staging' },
  ...extra
});

const renderPane = (run) => {
  const invoke = jest.fn(() => (run instanceof Error ? Promise.reject(run) : Promise.resolve(run)));
  window.ipcRenderer = { invoke };
  const store = configureStore({ reducer: { flows: flowsReducer } });

  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <FlowRunTabPane tab={{ pathname: RUN_DIR, type: 'flow-run' }} />
      </ThemeProvider>
    </Provider>
  );

  return { invoke, store };
};

describe('FlowRunTabPane', () => {
  it('reads the run under the root its own directory names', async () => {
    const { invoke } = renderPane(stored());

    await screen.findByTestId('flow-run-tab');

    expect(invoke).toHaveBeenCalledWith('renderer:flow-read-run', { scopeRoot: '/downloads/build-812', dir: RUN_DIR, stepIds: [] });
  });

  it('draws the graph the run recorded, with the outcomes it recorded', async () => {
    renderPane(stored());

    const graph = await screen.findByTestId('graph');

    expect(JSON.parse(graph.getAttribute('data-states'))).toMatchObject({ login: { state: 'success' }, pay: { state: 'failed' } });
    expect(screen.getByTestId('flow-run-tab-status')).toHaveTextContent('failed');
    expect(screen.getByText('Checkout')).toBeInTheDocument();
    expect(screen.getByText('ci-7 · staging')).toBeInTheDocument();
  });

  it('reads a selected step\'s capture from the same root', async () => {
    renderPane(stored());

    fireEvent.click(await screen.findByTestId('node-pay'));

    const detail = screen.getByTestId('detail');
    expect(detail).toHaveAttribute('data-step', 'pay');
    expect(detail).toHaveAttribute('data-scope-root', '/downloads/build-812');
    expect(detail).toHaveAttribute('data-run-dir', RUN_DIR);
  });

  /** There is no flow file here to fall back on, as §10's flow tab has. */
  it('says so when the run recorded no graph', async () => {
    renderPane(stored({ description: undefined }));

    expect(await screen.findByTestId('flow-run-no-graph')).toBeInTheDocument();
  });

  it('shows the host\'s message when the run cannot be read', async () => {
    renderPane(new Error('flow: run directory is outside .bruno-runs'));

    expect(await screen.findByTestId('flow-run-error')).toHaveTextContent('outside .bruno-runs');
  });
});
