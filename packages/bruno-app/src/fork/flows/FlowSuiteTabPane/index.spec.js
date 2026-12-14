import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import flowsReducer from 'fork/flows/slice';
import themes from 'themes/index';
import FlowSuiteTabPane from './index';

jest.mock('utils/common', () => ({ ...jest.requireActual('utils/common'), uuid: () => 'tab-uid' }));

/** 002 §10 — one suite, whole: the roster, each flow's outcome, and the way into each run. */

const theme = themes.dark || Object.values(themes)[0];

const SUITE_DIR = '/w/.bruno-runs/20260816-a1b2';

const record = (id, outcome, extra) => ({
  file: `/w/flows/${id}.flow.yml`,
  id,
  name: id,
  tags: [],
  outcome,
  ...extra
});

const suite = (extra) => ({
  dir: SUITE_DIR,
  startedAt: '2026-08-16T10:00:00.000Z',
  finishedAt: '2026-08-16T10:00:12.000Z',
  exitCode: 1,
  flows: [
    record('checkout', 'failed', { runDir: 'checkout-1' }),
    record('refund', 'passed', { runDir: 'refund-1', attempt: 2, flaky: true }),
    record('broken', 'invalid')
  ],
  ...extra
});

const storedRun = (dir) => ({
  runId: dir,
  dir,
  state: 'complete',
  status: 'failed',
  summary: { total: 4, passed: 3, failed: 1, skipped: 0, cancelled: 0 },
  result: { duration: 2400, iterations: [{ index: 0, steps: [] }] },
  capturedSteps: []
});

const renderPane = ({ suites = [suite()], flows = [], dir = SUITE_DIR } = {}) => {
  const invoke = jest.fn((channel, request) => {
    if (channel === 'renderer:flow-list-suites') {
      return Promise.resolve(suites);
    }
    if (channel === 'renderer:flow-read-run') {
      return Promise.resolve(storedRun(request.dir));
    }
    return Promise.resolve(undefined);
  });
  window.ipcRenderer = { invoke };

  const actions = [];
  const store = configureStore({
    reducer: {
      flows: flowsReducer,
      collections: () => ({ collections: [] }),
      workspaces: () => ({ workspaces: [{ uid: 'one', pathname: '/w', scratchCollectionUid: 'scratch' }], activeWorkspaceUid: 'one' })
    },
    middleware: (getDefault) => getDefault().concat(() => (next) => (action) => {
      actions.push(action);
      return next(action);
    })
  });
  if (flows.length) {
    store.dispatch({ type: 'flows/flowsLoaded', payload: { workspaceRoot: '/w', flows } });
  }

  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <FlowSuiteTabPane tab={{ pathname: dir, type: 'flow-suite' }} />
      </ThemeProvider>
    </Provider>
  );

  return { invoke, actions, store };
};

const tabsAdded = (actions) => actions.filter((action) => action.type === 'tabs/addTab').map((action) => action.payload);

describe('FlowSuiteTabPane', () => {
  it('reads the suite under the root its own directory names', async () => {
    const { invoke } = renderPane();

    await screen.findByTestId('flow-suite-tab');

    expect(invoke).toHaveBeenCalledWith('renderer:flow-list-suites', { scopeRoot: '/w' });
  });

  it('lists every flow of the roster with its outcome, and counts them by outcome', async () => {
    renderPane();

    expect(await screen.findByTestId('flow-suite-row-checkout')).toHaveAttribute('data-outcome', 'failed');
    expect(screen.getByTestId('flow-suite-row-refund')).toHaveAttribute('data-outcome', 'passed');
    expect(screen.getByTestId('flow-suite-row-broken')).toHaveAttribute('data-outcome', 'invalid');
    expect(screen.getByTestId('flow-suite-counts')).toHaveTextContent('3 flows');
    expect(screen.getByTestId('flow-suite-count-failed')).toHaveTextContent('1 failed');
    expect(screen.getByTestId('flow-suite-count-invalid')).toHaveTextContent('1 invalid');
    expect(screen.queryByTestId('flow-suite-count-skipped')).not.toBeInTheDocument();
  });

  it('fills a row\'s steps and duration from that run\'s own summary', async () => {
    const { invoke } = renderPane();

    const row = await screen.findByTestId('flow-suite-row-checkout');
    await within(row).findByText('3/4 passed · 1 failed');

    expect(within(row).getByText('2.40s')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('renderer:flow-read-run', { scopeRoot: '/w', dir: `${SUITE_DIR}/checkout-1`, stepIds: [] });
  });

  it('marks the attempt and a flaky pass', async () => {
    renderPane();

    const row = await screen.findByTestId('flow-suite-row-refund');

    expect(within(row).getByText('flaky')).toBeInTheDocument();
    expect(within(row).getByText('2')).toBeInTheDocument();
  });

  /** 001 §14.5: a flow that failed validation never opened a run directory. */
  it('offers no run for a flow that never opened one', async () => {
    renderPane();

    const row = await screen.findByTestId('flow-suite-row-broken');

    expect(within(row).getByText('no run')).toBeInTheDocument();
    expect(screen.queryByTestId('flow-suite-open-broken')).not.toBeInTheDocument();
  });

  it('opens a row\'s run in the flow\'s own tab when the flow is in this scope', async () => {
    const flow = { pathname: '/w/flows/checkout.flow.yml', filename: 'checkout.flow.yml', workspaceRoot: '/w' };
    const { actions, invoke } = renderPane({ flows: [flow] });

    fireEvent.click(await screen.findByTestId('flow-suite-open-checkout'));

    expect(tabsAdded(actions)).toEqual([expect.objectContaining({ type: 'flow', pathname: flow.pathname, collectionUid: 'scratch' })]);
    expect(invoke).toHaveBeenCalledWith('renderer:flow-read-run', expect.objectContaining({ dir: `${SUITE_DIR}/checkout-1`, scopeRoot: '/w' }));
  });

  /** A suite made elsewhere names files that are not here. */
  it('opens the run in a tab of its own when no flow here made it', async () => {
    const { actions } = renderPane();

    fireEvent.click(await screen.findByTestId('flow-suite-open-checkout'));

    expect(tabsAdded(actions)).toEqual([
      expect.objectContaining({ type: 'flow-run', pathname: `${SUITE_DIR}/checkout-1`, tabName: 'checkout', collectionUid: 'scratch' })
    ]);
  });

  it('names the suite a rerun came from, and opens it', async () => {
    const earlier = suite({ dir: '/w/.bruno-runs/20260815-ffff', startedAt: '2026-08-15T10:00:00.000Z' });
    const { actions } = renderPane({ suites: [suite({ retryOf: '20260815-ffff' }), earlier] });

    fireEvent.click(within(await screen.findByTestId('flow-suite-retry-of')).getByRole('button'));

    expect(tabsAdded(actions)).toEqual([expect.objectContaining({ type: 'flow-suite', pathname: earlier.dir })]);
  });

  it('lists the other suites of the same root, and opens the one chosen', async () => {
    const earlier = suite({ dir: '/w/.bruno-runs/20260815-ffff', startedAt: '2026-08-15T10:00:00.000Z' });
    const { actions } = renderPane({ suites: [suite(), earlier] });

    fireEvent.change(await screen.findByTestId('flow-suite-selector'), { target: { value: earlier.dir } });

    expect(tabsAdded(actions)).toEqual([expect.objectContaining({ type: 'flow-suite', pathname: earlier.dir })]);
  });

  it('says so when a roster was rebuilt from run folders', async () => {
    renderPane({ suites: [suite({ partial: true })] });

    expect(await screen.findByTestId('flow-suite-partial')).toBeInTheDocument();
  });

  it('says so when no suite is recorded at the directory', async () => {
    renderPane({ dir: '/w/.bruno-runs/gone' });

    expect(await screen.findByTestId('flow-suite-missing')).toHaveTextContent('/w/.bruno-runs/gone');
  });
});
