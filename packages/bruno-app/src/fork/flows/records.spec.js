import { openRunFromDisk, openRunTab, openSuiteTab } from './records';

jest.mock('utils/common', () => ({ ...jest.requireActual('utils/common'), uuid: () => 'tab-uid' }));

/** 002 §10 — opening a suite's tab, a run's, and either from a folder somebody picked. */

const state = (activeWorkspaceUid = 'one') => ({
  workspaces: { workspaces: [{ uid: 'one', scratchCollectionUid: 'scratch' }], activeWorkspaceUid }
});

const run = (thunk, getState = () => state()) => {
  const dispatched = [];
  const dispatch = (action) => {
    if (typeof action === 'function') {
      return action(dispatch, getState);
    }
    dispatched.push(action);
    return action;
  };
  return { result: dispatch(thunk), dispatched };
};

describe('record tabs', () => {
  it('opens a suite in the active workspace\'s strip, keyed on its directory', () => {
    const { dispatched } = run(openSuiteTab('/w/.bruno-runs/20260816-a1b2'));

    expect(dispatched).toEqual([
      expect.objectContaining({
        type: 'tabs/addTab',
        payload: expect.objectContaining({
          type: 'flow-suite',
          pathname: '/w/.bruno-runs/20260816-a1b2',
          tabName: 'Suite 20260816-a1b2',
          collectionUid: 'scratch',
          preview: false
        })
      })
    ]);
  });

  it('opens a run under the name given, or its directory name', () => {
    expect(run(openRunTab('/w/.bruno-runs/s/checkout-1', 'Checkout')).dispatched[0].payload).toMatchObject({ type: 'flow-run', tabName: 'Checkout' });
    expect(run(openRunTab('/w/.bruno-runs/s/checkout-1')).dispatched[0].payload.tabName).toBe('Run checkout-1');
  });

  it('opens nothing when no workspace strip is there to hold the tab', () => {
    expect(run(openSuiteTab('/w/.bruno-runs/s'), () => state('missing')).dispatched).toEqual([]);
  });
});

describe('opening a run from a folder', () => {
  const pick = (picked, located) => {
    const invoke = jest.fn((channel) => {
      if (channel === 'renderer:browse-directory') {
        return Promise.resolve(picked);
      }
      return located instanceof Error ? Promise.reject(located) : Promise.resolve(located);
    });
    window.ipcRenderer = { invoke };
    return invoke;
  };

  it('opens the suite the host found at the folder picked', async () => {
    const invoke = pick('/downloads/build/.bruno-runs', { kind: 'suite', dir: '/downloads/build/.bruno-runs/s1', scopeRoot: '/downloads/build' });

    const { result, dispatched } = run(openRunFromDisk());
    await result;

    expect(invoke).toHaveBeenCalledWith('renderer:flow-locate-run', { pathname: '/downloads/build/.bruno-runs' });
    expect(dispatched[0].payload).toMatchObject({ type: 'flow-suite', pathname: '/downloads/build/.bruno-runs/s1' });
  });

  it('opens a run directory as a run', async () => {
    pick('/d/.bruno-runs/s1/checkout-1', { kind: 'run', dir: '/d/.bruno-runs/s1/checkout-1', scopeRoot: '/d' });

    const { result, dispatched } = run(openRunFromDisk());
    await result;

    expect(dispatched[0].payload).toMatchObject({ type: 'flow-run', pathname: '/d/.bruno-runs/s1/checkout-1' });
  });

  it('does nothing when the dialog is dismissed', async () => {
    const invoke = pick(false);

    const { result, dispatched } = run(openRunFromDisk());

    await expect(result).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(dispatched).toEqual([]);
  });

  it('rejects with the host\'s message when the folder is not a capture', async () => {
    pick('/somewhere', new Error('Pick a .bruno-runs folder, or a suite or run folder inside one'));

    await expect(run(openRunFromDisk()).result).rejects.toThrow(/Pick a \.bruno-runs folder/);
  });
});
