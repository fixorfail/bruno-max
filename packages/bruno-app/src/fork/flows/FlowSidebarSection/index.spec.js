import React from 'react';

// `jest.setup.js` stubs nanoid with only `nanoid`, and `uuid()` reaches for `customAlphabet` — so a
// tab cannot be opened in a test without this. Counting rather than a constant, because two tabs
// sharing a uid is exactly what `addTab` treats as reopening the first one.
let mockUid = 0;
jest.mock('utils/common', () => ({
  ...jest.requireActual('utils/common'),
  uuid: () => `uid-${++mockUid}`
}));

// The section reports a suite's unsaved drafts and failures as toasts; the spec reads what it said.
jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.error = jest.fn();
  toast.success = jest.fn();
  return { __esModule: true, default: toast, Toaster: () => null };
});

import toast from 'react-hot-toast';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import { SidebarAccordionProvider } from 'components/Sidebar/SidebarAccordionContext';
import flowsReducer, { flowFolderUpdated } from 'fork/flows/slice';
import tabsReducer from 'providers/ReduxStore/slices/tabs';
import themes from 'themes/index';
import FlowSidebarSection from './index';

/** The slice's own initial state, so a key added to it does not break every fixture below. */
const initialFlowsState = () => flowsReducer(undefined, { type: '@@INIT' });

/**
 * 002 §4.1. The section is about one workspace — the active one — the way upstream's collection list
 * is. `state.flows.flows` is not: every scope the app has watched since launch accumulates there, and
 * nothing unwatches one when the workspace changes.
 */

const theme = themes.dark || Object.values(themes)[0];

const flowIn = (workspaceRoot, filename, collectionRoot, extra = {}) => ({
  pathname: `${collectionRoot || workspaceRoot}/flows/${filename}`,
  filename,
  workspaceRoot,
  collectionRoot,
  ...extra
});

const renderSection = ({
  flows,
  workspaces,
  activeWorkspaceUid,
  apiSpecs = [],
  sources = {},
  collections = [],
  configurations = {},
  suiteRun = null,
  folders = [],
  tabs = [],
  activeTabUid = null
}) => {
  const store = configureStore({
    reducer: {
      flows: flowsReducer,
      tabs: tabsReducer,
      apiSpec: () => ({ apiSpecs }),
      collections: () => ({ collections }),
      globalEnvironments: () => ({ globalEnvironments: [], activeGlobalEnvironmentUid: undefined }),
      workspaces: () => ({ workspaces, activeWorkspaceUid })
    },
    preloadedState: {
      flows: { ...initialFlowsState(), flows, sources, configurations, suiteRun, folders },
      tabs: { ...tabsReducer(undefined, { type: '@@INIT' }), tabs, activeTabUid }
    }
  });

  return {
    store,
    ...render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <DndProvider backend={HTML5Backend}>
            <SidebarAccordionProvider defaultExpanded={['flows']}>
              <FlowSidebarSection />
            </SidebarAccordionProvider>
          </DndProvider>
        </ThemeProvider>
      </Provider>
    )
  };
};

/**
 * Opens the menu of one row. By the row rather than by position, because §4.1d gives the group label
 * and every folder a menu of their own.
 */
const openRowMenu = (relativePath) =>
  fireEvent.click(within(screen.getByTestId(`flow-row-${relativePath}`)).getByTestId('flow-menu-trigger'));

describe('FlowSidebarSection', () => {
  const workspaces = [
    { uid: 'one', type: 'default', pathname: '/home/dev/workspace-one', collections: [{ path: '/home/dev/payments' }] },
    { uid: 'two', pathname: '/home/dev/workspace-two', collections: [{ path: '/home/dev/billing' }] }
  ];

  const flows = [
    flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
    flowIn('/home/dev/workspace-two', 'onboarding.flow.yml'),
    // A collection's scope records the collection's own path as its workspace root, because no
    // emitter of `main:collection-opened` passes a workspace path for it to use instead.
    flowIn('/home/dev/payments', 'refund.flow.yml', '/home/dev/payments'),
    flowIn('/home/dev/billing', 'invoice.flow.yml', '/home/dev/billing')
  ];

  it('lists the active workspace, and its collections, and nothing else', () => {
    renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });

    expect(screen.getByTestId('flow-row-checkout.flow.yml')).toBeInTheDocument();
    expect(screen.getByTestId('flow-row-refund.flow.yml')).toBeInTheDocument();
    expect(screen.queryByTestId('flow-row-onboarding.flow.yml')).not.toBeInTheDocument();
    expect(screen.queryByTestId('flow-row-invoice.flow.yml')).not.toBeInTheDocument();
  });

  /** The defect: every workspace was watched at once, so the section never changed with the choice. */
  it('changes with the active workspace', () => {
    renderSection({ flows, workspaces, activeWorkspaceUid: 'two' });

    expect(screen.getByTestId('flow-row-onboarding.flow.yml')).toBeInTheDocument();
    expect(screen.getByTestId('flow-row-invoice.flow.yml')).toBeInTheDocument();
    expect(screen.queryByTestId('flow-row-checkout.flow.yml')).not.toBeInTheDocument();
    expect(screen.queryByTestId('flow-row-refund.flow.yml')).not.toBeInTheDocument();
  });

  /**
   * §4.1: a library flow is a different kind of thing to run — 001 §12.5 keeps it out of a glob run,
   * and running one directly means supplying its params first — so it is listed apart rather than
   * interleaved with the flows above it.
   */
  describe('libraries', () => {
    const withLibraries = [
      flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
      flowIn('/home/dev/workspace-one', 'login.flow.yml', undefined, { library: true }),
      flowIn('/home/dev/payments', 'refund.flow.yml', '/home/dev/payments')
    ];

    const rowOrder = () =>
      [...document.querySelectorAll('.flow-subgroup-label, .flow-row')].map((element) =>
        (element.classList.contains('flow-row') ? element.dataset.testid : element.textContent));

    it('lists them last, under their own label', () => {
      renderSection({ flows: withLibraries, workspaces, activeWorkspaceUid: 'one' });

      expect(rowOrder()).toEqual([
        'flow-row-checkout.flow.yml',
        'Libraries',
        'flow-row-login.flow.yml',
        'flow-row-refund.flow.yml'
      ]);
    });

    /**
     * The flag rides the watcher's tree entry, so it is known for a flow nobody has opened — which
     * is every flow in this list. Read from a description instead, the label would appear only after
     * the flow had been opened, which is exactly when the reader no longer needs it.
     */
    it('groups a library nobody has opened', () => {
      renderSection({ flows: withLibraries, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-subgroup-libraries')).toBeInTheDocument();
    });

    /** 001 §12.6: the watcher's entry carries the skip, so the row says so before anyone opens it. */
    it('marks a skipped flow, with its reason on hover', () => {
      renderSection({
        flows: [flowIn('/home/dev/workspace-one', 'vendor.flow.yml', undefined, { skip: { reason: 'Sandbox down' } })],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(screen.getByTestId('flow-skip-vendor.flow.yml')).toHaveAttribute('title', 'Sandbox down');
    });

    it('labels nothing when a scope has no libraries', () => {
      renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.queryByTestId('flow-subgroup-libraries')).not.toBeInTheDocument();
    });

    /** A scope holding only libraries still says so, rather than listing them as ordinary flows. */
    it('labels them in a scope that holds nothing else', () => {
      renderSection({
        flows: [flowIn('/home/dev/workspace-one', 'login.flow.yml', undefined, { library: true })],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(rowOrder()).toEqual(['Libraries', 'flow-row-login.flow.yml']);
    });
  });

  /** One workspace is shown at a time, so there is one group that can be called "Workspace". */
  it('has a single workspace group, whatever else is watched', () => {
    renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });

    expect(screen.getAllByText('Workspace')).toHaveLength(1);
    expect(screen.getByText('payments')).toBeInTheDocument();
  });

  it('falls back to the default workspace when the active one is not loaded', () => {
    renderSection({ flows, workspaces, activeWorkspaceUid: 'closed-since' });

    expect(screen.getByTestId('flow-row-checkout.flow.yml')).toBeInTheDocument();
    expect(screen.queryByTestId('flow-row-onboarding.flow.yml')).not.toBeInTheDocument();
  });

  /**
   * 002 §4.3. Raw YAML editing is reached from the row's menu rather than by opening the flow, which
   * is what keeps it the non-standard way in.
   */
  describe('the row menu (§4.3)', () => {
    const open = () => {
      const { store } = renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });
      openRowMenu('checkout.flow.yml');
      return store;
    };

    it('opens the raw editor as its own tab, not the run view', () => {
      const store = open();

      fireEvent.click(screen.getByTestId('flow-edit-yaml-checkout.flow.yml'));

      const tabs = store.getState().tabs.tabs;
      expect(tabs).toHaveLength(1);
      expect(tabs[0]).toMatchObject({ type: 'flow-yaml', pathname: '/home/dev/workspace-one/flows/checkout.flow.yml' });
    });

    /** Upstream dedupes on pathname *and* type, which is what lets one flow have both open at once. */
    it('leaves the flow openable in the run view as well', () => {
      const store = open();
      fireEvent.click(screen.getByTestId('flow-edit-yaml-checkout.flow.yml'));

      fireEvent.click(screen.getByTestId('flow-row-checkout.flow.yml'));

      expect(store.getState().tabs.tabs.map((tab) => tab.type)).toEqual(['flow-yaml', 'flow']);
    });

    /** The row underneath opens the flow; a click meant for the menu must not do that as well. */
    it('does not open the run view when the menu itself is clicked', () => {
      const store = open();

      expect(store.getState().tabs.tabs).toHaveLength(0);
    });
  });

  /**
   * 002 §4.5 — the `.js` helpers `use:` names, listed so they are visible without opening a flow.
   * Last, below the libraries: the list answers "what can I run here" from the top down, and a
   * script is the furthest thing from an answer to it.
   */
  describe('scripts (§4.5)', () => {
    const scriptIn = (root, filename) => ({
      pathname: `${root}/flows/scripts/${filename}`,
      filename,
      workspaceRoot: root,
      script: true
    });

    const mixed = [
      flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
      flowIn('/home/dev/workspace-one', 'login.flow.yml', undefined, { library: true }),
      scriptIn('/home/dev/workspace-one', 'text.js')
    ];

    const rowOrder = () =>
      [...document.querySelectorAll('.flow-subgroup-label, .flow-row')].map((element) =>
        (element.classList.contains('flow-row') ? element.dataset.testid : element.textContent));

    it('lists them last, under their own label', () => {
      renderSection({ flows: mixed, workspaces, activeWorkspaceUid: 'one' });

      expect(rowOrder()).toEqual([
        'flow-row-checkout.flow.yml',
        'Libraries',
        'flow-row-login.flow.yml',
        'Scripts',
        'flow-row-text.js'
      ]);
    });

    it('labels nothing when a scope has no scripts', () => {
      renderSection({ flows: [mixed[0]], workspaces, activeWorkspaceUid: 'one' });

      expect(screen.queryByTestId('flow-subgroup-scripts')).not.toBeInTheDocument();
    });

    it('opens the script in its own editor tab, named by its file', () => {
      const { store } = renderSection({ flows: mixed, workspaces, activeWorkspaceUid: 'one' });

      fireEvent.click(screen.getByTestId('flow-row-text.js'));

      expect(store.getState().tabs.tabs).toHaveLength(1);
      expect(store.getState().tabs.tabs[0]).toMatchObject({
        type: 'flow-script',
        pathname: '/home/dev/workspace-one/flows/scripts/text.js',
        tabName: 'text.js'
      });
    });

    /**
     * §4.5: one item, because a `.js` has one thing about it to change. `Edit Yaml` and the flow
     * properties both act on a `meta:` block a script does not have.
     */
    it('carries a row menu holding Rename and the reveal, and no flow item', () => {
      renderSection({ flows: [mixed[2]], workspaces, activeWorkspaceUid: 'one' });

      openRowMenu('text.js');

      expect(screen.getByTestId('script-rename-text.js')).toBeInTheDocument();
      expect(screen.getByTestId('flow-reveal-text.js')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-edit-yaml-text.js')).not.toBeInTheDocument();
      expect(screen.queryByTestId('flow-properties-text.js')).not.toBeInTheDocument();
    });

    it('opens the rename dialog on the name the file already has', async () => {
      window.ipcRenderer = { invoke: jest.fn(async () => undefined) };
      renderSection({ flows: [mixed[2]], workspaces, activeWorkspaceUid: 'one' });

      openRowMenu('text.js');
      fireEvent.click(screen.getByTestId('script-rename-text.js'));

      // The stem, not the filename — the extension is the form's, not the author's.
      expect(await screen.findByTestId('rename-script-file-name')).toHaveValue('text');
    });

    /** A click meant for the menu must not also open the script behind it. */
    it('does not open the script when the menu itself is clicked', () => {
      const { store } = renderSection({ flows: [mixed[2]], workspaces, activeWorkspaceUid: 'one' });

      openRowMenu('text.js');

      expect(store.getState().tabs.tabs).toHaveLength(0);
    });

    /** A script is named by its file and nothing else — the watcher reads no `meta:` from one. */
    it('is listed by its filename', () => {
      renderSection({ flows: [mixed[2]], workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByText('text.js')).toBeInTheDocument();
    });
  });

  /**
   * 002 §4.4 — the row menu's second item: the `meta:` block and the file's own name, together,
   * because they are the two things that carry a flow's name and neither is editable anywhere else.
   */
  describe('the properties dialog (§4.4)', () => {
    const named = { ...flowIn('/home/dev/workspace-one', 'checkout.flow.yml'), name: 'Checkout' };

    let invoke;

    beforeEach(() => {
      invoke = jest.fn(async (channel) =>
        (channel === 'renderer:flow-read-properties'
          ? { filename: 'checkout.flow.yml', name: 'Checkout', description: 'the happy path', tags: ['smoke'], library: false }
          : undefined));
      window.ipcRenderer = { invoke };
    });

    const openMenu = (sources = {}) => {
      const rendered = renderSection({ flows: [named], workspaces, activeWorkspaceUid: 'one', sources });
      openRowMenu('checkout.flow.yml');
      return rendered;
    };

    it('opens on what the file says, not on what the sidebar row shows', async () => {
      openMenu();

      fireEvent.click(screen.getByTestId('flow-properties-checkout.flow.yml'));

      await screen.findByTestId('flow-properties-name');
      expect(screen.getByTestId('flow-properties-name')).toHaveValue('Checkout');
      expect(screen.getByTestId('flow-properties-description')).toHaveValue('the happy path');
      expect(screen.getByTestId('flow-properties-tags')).toHaveValue('smoke');
      // The extension is the form's, not the author's — the field holds the stem.
      expect(screen.getByTestId('flow-properties-file-name')).toHaveValue('checkout');
      expect(invoke).toHaveBeenCalledWith('renderer:flow-read-properties', expect.objectContaining({
        entry: named.pathname
      }));
    });

    /**
     * The dialog writes the text on disk. A dirty editor means the disk is already behind what the
     * author is looking at, and the next auto-save would put the draft back over the properties
     * they had just set — with nothing on either surface saying so.
     */
    it('refuses to open over a raw editor with unsaved changes', async () => {
      openMenu({ [named.pathname]: { content: 'version: 2\n', saved: 'version: 1\n' } });

      fireEvent.click(screen.getByTestId('flow-properties-checkout.flow.yml'));

      await waitFor(() => expect(invoke).not.toHaveBeenCalledWith('renderer:flow-read-properties', expect.anything()));
      expect(screen.queryByTestId('flow-properties-name')).not.toBeInTheDocument();
    });

    /** A clean editor has nothing to lose, so having one open is not a reason to refuse. */
    it('opens over a raw editor whose text matches the file', async () => {
      openMenu({ [named.pathname]: { content: 'version: 1\n', saved: 'version: 1\n' } });

      fireEvent.click(screen.getByTestId('flow-properties-checkout.flow.yml'));

      await screen.findByTestId('flow-properties-name');
    });
  });

  /**
   * 002 §4.7 — the row menu's third item: the create form, opened over the flow that was clicked.
   */
  describe('duplicating a flow (§4.7)', () => {
    const named = { ...flowIn('/home/dev/workspace-one', 'checkout.flow.yml'), name: 'Checkout' };

    let invoke;

    beforeEach(() => {
      invoke = jest.fn(async (channel) =>
        (channel === 'renderer:flow-read-properties'
          ? {
              filename: 'checkout.flow.yml',
              name: 'Checkout',
              description: 'the happy path',
              tags: ['smoke'],
              library: true
            }
          : undefined));
      window.ipcRenderer = { invoke };
    });

    const openDuplicate = (sources = {}) => {
      const rendered = renderSection({ flows: [named], workspaces, activeWorkspaceUid: 'one', sources });
      openRowMenu('checkout.flow.yml');
      fireEvent.click(screen.getByTestId('flow-duplicate-checkout.flow.yml'));
      return rendered;
    };

    it('opens the create form on the source flow, named as a copy', async () => {
      openDuplicate();

      expect(await screen.findByTestId('create-flow-name')).toHaveValue('Checkout copy');
      expect(screen.getByTestId('create-flow-file-name')).toHaveValue('checkout-copy');
      expect(screen.getByTestId('create-flow-description')).toHaveValue('the happy path');
      expect(screen.getByTestId('create-flow-tags')).toHaveValue('smoke');
      expect(screen.getByTestId('create-flow-library')).toBeChecked();
    });

    /** The copy lands beside its original unless the author browses somewhere else. */
    it('offers the source flow\'s own directory', async () => {
      openDuplicate();

      expect(await screen.findByTestId('create-flow-location')).toHaveValue('/home/dev/workspace-one/flows');
    });

    /**
     * A duplicate binds what its source binds, so there is nothing to choose — and a list that could
     * only show the specs open in this workspace would read as complete while missing the rest.
     */
    it('offers no api spec list, and says what is carried over instead', async () => {
      openDuplicate();

      expect(await screen.findByTestId('create-flow-duplicate-note')).toHaveTextContent('checkout.flow.yml');
      expect(screen.queryByTestId('create-flow-api-list')).not.toBeInTheDocument();
    });

    it('duplicates through the host, sending the form\'s meta and no document', async () => {
      openDuplicate();
      await screen.findByTestId('create-flow-name');

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Checkout nightly' } });
      fireEvent.click(screen.getByText('Duplicate'));

      await waitFor(() =>
        expect(invoke).toHaveBeenCalledWith('renderer:flow-duplicate', {
          entry: named.pathname,
          scope: { workspaceRoot: '/home/dev/workspace-one', collectionRoot: undefined },
          directory: '/home/dev/workspace-one/flows',
          filename: 'checkout-copy.flow.yml',
          properties: { name: 'Checkout nightly', description: 'the happy path', tags: ['smoke'], library: true }
        }));
      expect(invoke).not.toHaveBeenCalledWith('renderer:flow-create', expect.anything());
    });

    /**
     * The host copies the file on disk, so a draft the author is looking at would be silently
     * missing from the duplicate — in a file they would go on to edit as though it had it.
     */
    it('refuses to open over a raw editor with unsaved changes', async () => {
      openDuplicate({ [named.pathname]: { content: 'version: 2\n', saved: 'version: 1\n' } });

      await waitFor(() => expect(invoke).not.toHaveBeenCalledWith('renderer:flow-read-properties', expect.anything()));
      expect(screen.queryByTestId('create-flow-name')).not.toBeInTheDocument();
    });

    /** §4.5's scripts and §4.6's fixtures have no document with a `meta:` to rewrite. */
    it('is not offered on a script', () => {
      renderSection({
        flows: [{
          pathname: '/home/dev/workspace-one/flows/scripts/text.js',
          filename: 'text.js',
          workspaceRoot: '/home/dev/workspace-one',
          script: true
        }],
        workspaces,
        activeWorkspaceUid: 'one'
      });
      openRowMenu('text.js');

      expect(screen.queryByTestId('flow-duplicate-text.js')).not.toBeInTheDocument();
    });
  });

  /** §4.1: the filename is the fallback, not the label — a flow that names itself reads by that name. */
  describe('the row label', () => {
    const named = { ...flowIn('/home/dev/workspace-one', 'checkout.flow.yml'), name: 'Checkout' };

    it('uses the declared name, and the filename for a flow without one', () => {
      renderSection({
        flows: [named, flowIn('/home/dev/workspace-one', 'refund.flow.yml')],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(screen.getByText('Checkout')).toBeInTheDocument();
      expect(screen.getByText('refund.flow.yml')).toBeInTheDocument();
    });

    it('names the run tab the same way, and the raw editor by its file', () => {
      const { store } = renderSection({ flows: [named], workspaces, activeWorkspaceUid: 'one' });

      fireEvent.click(screen.getByTestId('flow-row-checkout.flow.yml'));
      openRowMenu('checkout.flow.yml');
      fireEvent.click(screen.getByTestId('flow-edit-yaml-checkout.flow.yml'));

      expect(store.getState().tabs.tabs.map((tab) => [tab.type, tab.tabName])).toEqual([
        ['flow', 'Checkout'],
        ['flow-yaml', 'checkout.flow.yml']
      ]);
    });
  });

  /** Another workspace's watched flows are not this one's, so the section is empty rather than full. */
  it('says so when the active workspace has no flows of its own', () => {
    renderSection({
      flows: [flowIn('/home/dev/workspace-one', 'checkout.flow.yml')],
      workspaces,
      activeWorkspaceUid: 'two'
    });

    expect(screen.getByText('No flows found')).toBeInTheDocument();
  });
  /**
   * 002 §4.1 — starting a flow from the section header, rather than by hand-writing the file.
   *
   * The assertions are on what reaches `renderer:flow-create`, because that payload *is* the flow:
   * the sidebar row that follows arrives through the watcher, which this test has no way to run.
   */
  describe('creating a flow', () => {
    const workspaceWithSpecs = [
      {
        uid: 'one',
        type: 'default',
        pathname: '/home/dev/workspace-one',
        collections: [],
        apiSpecs: [{ path: '/home/dev/workspace-one/apispec/auth-v2.yaml' }]
      }
    ];

    const loadedSpecs = [
      {
        uid: 'spec-1',
        name: 'Auth API',
        filename: 'auth-v2.yaml',
        pathname: '/home/dev/workspace-one/apispec/auth-v2.yaml'
      }
    ];

    let invoke;

    beforeEach(() => {
      invoke = jest.fn(async (channel, request) =>
        (channel === 'renderer:flow-folder' ? `${request.scopeRoot}/flows` : undefined));
      window.ipcRenderer = { invoke };
    });

    const openForm = async () => {
      renderSection({
        flows: [],
        workspaces: workspaceWithSpecs,
        activeWorkspaceUid: 'one',
        apiSpecs: loadedSpecs
      });

      fireEvent.click(screen.getByTestId('flows-header-add'));
      await screen.findByTestId('create-flow-name');
    };

    it('opens the form on the workspace flows folder', async () => {
      await openForm();

      expect(invoke).toHaveBeenCalledWith('renderer:flow-folder', { scopeRoot: '/home/dev/workspace-one' });
      expect(screen.getByTestId('create-flow-location')).toHaveValue('/home/dev/workspace-one/flows');
    });

    it('writes the name, the description and the checked specs', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Checkout' } });
      fireEvent.change(screen.getByTestId('create-flow-description'), { target: { value: 'the happy path' } });
      fireEvent.click(screen.getByTestId('create-flow-api-auth-v2.yaml'));
      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request).toMatchObject({
        directory: '/home/dev/workspace-one/flows',
        filename: 'checkout.flow.yml'
      });
      // 002-C R4: the form sends what the flow declares, and the host writes the document.
      expect(request.properties).toMatchObject({ name: 'Checkout', description: 'the happy path' });
      expect(request.apis).toEqual([{ alias: 'auth-v2', source: '/home/dev/workspace-one/apispec/auth-v2.yaml' }]);
    });

    /**
     * The name is prose and the file name is a filename; a blank file name is the author saying
     * "call it after the flow", not the author leaving a required field empty.
     */
    it('names the file after the flow when the file name is left blank', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Order Fulfillment' } });
      fireEvent.blur(screen.getByTestId('create-flow-name'));

      expect(screen.getByTestId('create-flow-file-name')).toHaveValue('order-fulfillment');

      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));
      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request.filename).toBe('order-fulfillment.flow.yml');
      expect(request.properties.name).toBe('Order Fulfillment');
    });

    it('keeps a file name the author typed', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-file-name'), { target: { value: 'f2-checkout' } });
      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Order Fulfillment' } });
      fireEvent.blur(screen.getByTestId('create-flow-name'));

      expect(screen.getByTestId('create-flow-file-name')).toHaveValue('f2-checkout');

      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));
      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request.filename).toBe('f2-checkout.flow.yml');
      expect(request.properties.name).toBe('Order Fulfillment');
    });

    /** The name is YAML text, so what it may contain is not what a filename may contain. */
    it('accepts a name no filename could hold, and files it under a name one can', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Order: fulfillment / v2' } });
      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request.filename).toBe('order-fulfillment-v2.flow.yml');
      // The name is the author's prose and travels as prose; the quoting a colon needs is the
      // host's problem, and `ipc/flow/index.spec.js` is where it is asserted.
      expect(request.properties.name).toBe('Order: fulfillment / v2');
    });

    /** Version suffixes are how the flows and specs on disk are named; `auth-v-2` is not one. */
    it('keeps a version suffix whole when deriving the file name', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Auth V2' } });
      fireEvent.blur(screen.getByTestId('create-flow-name'));

      expect(screen.getByTestId('create-flow-file-name')).toHaveValue('auth-v2');
    });

    /** A file name that survives neither typing nor derivation is the one case with nothing to use. */
    it('refuses a file name that cannot be derived or typed', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: '///' } });
      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(document.querySelector('.text-red-500')).toBeInTheDocument());
      expect(document.querySelector('.text-red-500').textContent).toBe('File name cannot be empty.');
      expect(invoke).not.toHaveBeenCalledWith('renderer:flow-create', expect.anything());
    });

    /** §12.5: a library is one because its author said so, which is the only place that is said. */
    it('marks the flow a library when the box is checked', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Login' } });
      fireEvent.click(screen.getByTestId('create-flow-library'));
      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request.properties.library).toBe(true);
    });

    /** A spec left unchecked is one the flow does not bind, not one it binds and never uses. */
    it('binds no api when none is checked', async () => {
      await openForm();

      fireEvent.change(screen.getByTestId('create-flow-name'), { target: { value: 'Checkout' } });
      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-create', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-create');
      expect(request.apis).toEqual([]);
    });

    it('creates nothing without a name', async () => {
      await openForm();

      fireEvent.click(screen.getByTestId('create-flow-submit-btn'));

      await waitFor(() => expect(document.querySelector('.text-red-500')).toBeInTheDocument());
      expect(document.querySelector('.text-red-500').textContent).toBe('Name is required');
      expect(invoke).not.toHaveBeenCalledWith('renderer:flow-create', expect.anything());
    });

    /** The list is the sidebar's own pairing, so a spec that is not the workspace's is not offered. */
    it('offers only the api specs the workspace holds', async () => {
      renderSection({
        flows: [],
        workspaces: workspaceWithSpecs,
        activeWorkspaceUid: 'one',
        apiSpecs: [...loadedSpecs, { uid: 'spec-2', filename: 'other.yaml', pathname: '/elsewhere/other.yaml' }]
      });

      fireEvent.click(screen.getByTestId('flows-header-add'));
      await screen.findByTestId('create-flow-api-auth-v2.yaml');

      expect(screen.queryByTestId('create-flow-api-other.yaml')).not.toBeInTheDocument();
    });
  });

  /**
   * 002 §4.1a. The watcher has always reported a flow at any depth under `flows/`, so these entries
   * are nothing new — what is new is that the directory holding one says something in the sidebar.
   */
  describe('folders', () => {
    const nested = (workspaceRoot, relativePath, collectionRoot, extra = {}) => ({
      pathname: `${collectionRoot || workspaceRoot}/flows/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot,
      collectionRoot,
      ...extra
    });

    const inFolders = [
      nested('/home/dev/workspace-one', 'checkout.flow.yml'),
      nested('/home/dev/workspace-one', 'company/create_company.flow.yml'),
      nested('/home/dev/workspace-one', 'company/billing/invoice.flow.yml')
    ];

    const openFolder = (path) => fireEvent.click(screen.getByTestId(`flow-folder-${path}`));

    const rowOrder = () =>
      [...document.querySelectorAll('.flow-folder, .flow-row')].map((element) => element.dataset.testid);

    it('names each directory as a row of its own', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-folder-company')).toBeInTheDocument();
    });

    /**
     * Collapsed is what upstream's collection folders do — `slices/collections` creates every folder
     * item collapsed — so it is what a reader of this sidebar already expects of a folder row.
     */
    it('starts collapsed, showing nothing inside', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.queryByTestId('flow-row-company/create_company.flow.yml')).not.toBeInTheDocument();
      expect(screen.queryByTestId('flow-folder-company/billing')).not.toBeInTheDocument();
    });

    it('shows what is inside when it is opened, one level at a time', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      openFolder('company');

      expect(screen.getByTestId('flow-row-company/create_company.flow.yml')).toBeInTheDocument();
      expect(screen.getByTestId('flow-folder-company/billing')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-row-company/billing/invoice.flow.yml')).not.toBeInTheDocument();

      openFolder('company/billing');

      expect(screen.getByTestId('flow-row-company/billing/invoice.flow.yml')).toBeInTheDocument();
    });

    it('closes again on a second click', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      openFolder('company');
      openFolder('company');

      expect(screen.queryByTestId('flow-row-company/create_company.flow.yml')).not.toBeInTheDocument();
    });

    it('lists folders above the flows beside them', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      expect(rowOrder()).toEqual(['flow-folder-company', 'flow-row-checkout.flow.yml']);
    });

    /** A flow at the top of its bucket is identified the way it was before folders existed. */
    it('leaves an unnested flow identified by its filename', () => {
      renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-row-checkout.flow.yml')).toBeInTheDocument();
    });

    /**
     * Two folders holding the same filename is the ordinary reason to have folders at all, and a
     * duplicate `data-testid` does not fail where it is created — it fails in whichever test reaches
     * for it second.
     */
    it('distinguishes the same filename in two folders, on the row and in its menu', async () => {
      renderSection({
        flows: [
          nested('/home/dev/workspace-one', 'company/create.flow.yml'),
          nested('/home/dev/workspace-one', 'user/create.flow.yml')
        ],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      openFolder('company');
      openFolder('user');

      expect(screen.getByTestId('flow-row-company/create.flow.yml')).toBeInTheDocument();
      expect(screen.getByTestId('flow-row-user/create.flow.yml')).toBeInTheDocument();

      openRowMenu('company/create.flow.yml');
      expect(await screen.findByTestId('flow-edit-yaml-company/create.flow.yml')).toBeInTheDocument();
    });

    it('opens a nested flow in its run view', () => {
      const { store } = renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

      openFolder('company');
      fireEvent.click(screen.getByTestId('flow-row-company/create_company.flow.yml'));

      expect(store.getState().tabs.tabs).toEqual([
        expect.objectContaining({
          type: 'flow',
          pathname: '/home/dev/workspace-one/flows/company/create_company.flow.yml'
        })
      ]);
    });

    /** §4.1: a library is bucketed apart, and its own directory is a folder inside that bucket. */
    it('nests a library under the Libraries label', () => {
      renderSection({
        flows: [
          nested('/home/dev/workspace-one', 'checkout.flow.yml'),
          nested('/home/dev/workspace-one', 'auth/login.flow.yml', undefined, { library: true })
        ],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(rowOrder()).toEqual(['flow-row-checkout.flow.yml', 'flow-folder-auth']);
      expect(screen.getByTestId('flow-subgroup-libraries')).toBeInTheDocument();

      openFolder('auth');

      expect(screen.getByTestId('flow-row-auth/login.flow.yml')).toBeInTheDocument();
    });

    /**
     * One directory holding both kinds is drawn as two rows, either side of the `Libraries` label —
     * so they open independently. A row that opens because a different row was clicked is an
     * unexplained jump, whatever the two share on disk.
     */
    it('opens a folder independently of its twin in another bucket', () => {
      renderSection({
        flows: [
          nested('/home/dev/workspace-one', 'company/create.flow.yml'),
          nested('/home/dev/workspace-one', 'company/login.flow.yml', undefined, { library: true })
        ],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      const [inFlows, inLibraries] = screen.getAllByTestId('flow-folder-company');
      expect(inLibraries).toBeInTheDocument();

      fireEvent.click(inFlows);

      expect(screen.getByTestId('flow-row-company/create.flow.yml')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-row-company/login.flow.yml')).not.toBeInTheDocument();
    });

    /**
     * §4.5: a helper's folders are counted from `flows/scripts/`, so the `Scripts` label is not
     * immediately restated as a `scripts` folder row underneath it.
     */
    it('counts a script folder from the scripts directory', () => {
      renderSection({
        flows: [nested('/home/dev/workspace-one', 'scripts/auth/sign.js', undefined, { script: true })],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(screen.queryByTestId('flow-folder-scripts')).not.toBeInTheDocument();
      expect(screen.getByTestId('flow-folder-auth')).toBeInTheDocument();
    });

    /** A folder is keyed by its absolute path, so opening one does not open another that shares a name. */
    it('opens only the folder that was clicked when two scopes name one alike', () => {
      renderSection({
        flows: [
          nested('/home/dev/workspace-one', 'company/create.flow.yml'),
          nested('/home/dev/payments', 'company/refund.flow.yml', '/home/dev/payments')
        ],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      fireEvent.click(screen.getAllByTestId('flow-folder-company')[0]);

      expect(screen.getByTestId('flow-row-company/create.flow.yml')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-row-company/refund.flow.yml')).not.toBeInTheDocument();
    });

    describe('the header actions', () => {
      const openHeaderMenu = () => fireEvent.click(screen.getByTestId('flows-header-actions'));

      it('open every folder at every depth', () => {
        renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

        openHeaderMenu();
        fireEvent.click(screen.getByTestId('flows-header-actions-menu-expand-folders'));

        expect(screen.getByTestId('flow-row-company/create_company.flow.yml')).toBeInTheDocument();
        expect(screen.getByTestId('flow-row-company/billing/invoice.flow.yml')).toBeInTheDocument();
      });

      it('close every folder again', () => {
        renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

        openHeaderMenu();
        fireEvent.click(screen.getByTestId('flows-header-actions-menu-expand-folders'));
        openHeaderMenu();
        fireEvent.click(screen.getByTestId('flows-header-actions-menu-collapse-folders'));

        expect(screen.queryByTestId('flow-row-company/create_company.flow.yml')).not.toBeInTheDocument();
        expect(screen.queryByTestId('flow-folder-company')).toBeInTheDocument();
      });

      /**
       * Folding and 003 §2's flow count are each offered only where they could change something, so
       * a section with one flow and no folders carries neither. What it still carries is §10's
       * open-from-folder, the one entry that needs nothing in the workspace.
       */
      it('leave the menu holding only open-from-folder when the section holds no folders and one flow', () => {
        renderSection({ flows: [flows[0]], workspaces, activeWorkspaceUid: 'one' });

        openHeaderMenu();

        expect(screen.getByTestId('flow-open-run-from-disk')).toBeInTheDocument();
        expect(screen.queryByTestId('flows-header-actions-menu-expand-folders')).not.toBeInTheDocument();
        expect(screen.queryByTestId('flow-parallel-4')).not.toBeInTheDocument();
      });

      /**
       * With more than one flow the menu carries 003 §2's count even without folders.
       */
      it('leave the menu holding the flow count when there is more than one flow to run', () => {
        renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });

        openHeaderMenu();

        expect(screen.getByTestId('flow-parallel-4')).toBeInTheDocument();
        expect(screen.queryByTestId('flows-header-actions-menu-expand-folders')).not.toBeInTheDocument();
      });

      /** The `+` creates; folding lives next to it rather than inside it. */
      it('are not in the create menu', () => {
        renderSection({ flows: inFolders, workspaces, activeWorkspaceUid: 'one' });

        fireEvent.click(screen.getByTestId('flows-header-add'));

        expect(screen.queryByTestId('flows-header-actions-menu-expand-folders')).not.toBeInTheDocument();
      });
    });
  });

  /**
   * 002 §10 — re-running the flows of the last suite that did not pass, from the section header.
   *
   * The assertions are on what reaches `renderer:flow-run-suite`, because that payload *is* the
   * retry: what each flow does next arrives on the unchanged per-flow stream, into the flow's own
   * tab, which this section never draws.
   */
  describe('rerunning failed flows (§10)', () => {
    const workspaceFlows = [
      flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
      flowIn('/home/dev/workspace-one', 'refund.flow.yml'),
      flowIn('/home/dev/payments', 'invoice.flow.yml', '/home/dev/payments')
    ];

    const record = (file, outcome) => ({ file, id: file.split('/').pop().replace('.flow.yml', ''), name: file, outcome });

    const suite = ({ dir, startedAt, flows, partial }) => ({ dir, suiteId: dir, startedAt, flows, partial });

    /** `renderer:flow-list-suites` answers per scope root, so a test says what each scope holds. */
    let invoke;
    const listing = (byScopeRoot) => {
      invoke = jest.fn(async (channel, request) =>
        (channel === 'renderer:flow-list-suites' ? byScopeRoot[request.scopeRoot] || [] : undefined));
      window.ipcRenderer = { invoke };
    };

    const openMenu = async (options) => {
      const rendered = renderSection(options);
      fireEvent.click(await screen.findByTestId('flows-header-actions'));
      return rendered;
    };

    const workspaceSuite = (flows, extras = {}) => ({
      '/home/dev/workspace-one': [suite({ dir: '/home/dev/workspace-one/.bruno-runs/suite-2', startedAt: '2026-02-03T10:00:00.000Z', flows, ...extras })]
    });

    it('counts the flows of the newest suite that did not pass', async () => {
      listing(workspaceSuite([
        record('/home/dev/workspace-one/flows/checkout.flow.yml', 'passed'),
        record('/home/dev/workspace-one/flows/refund.flow.yml', 'failed')
      ]));

      await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-rerun-failed')).toHaveTextContent('Rerun failed flows (1)');
    });

    /** A flow run on its own writes a suite directory too, and no suite event says so. */
    it('finds the suite a single run just wrote, when that run ends', async () => {
      const held = {};
      listing(held);
      const { store } = renderSection({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });
      const pathname = '/home/dev/workspace-one/flows/checkout.flow.yml';
      const events = (list) => store.dispatch({ type: 'flows/runEventsReceived', payload: { runId: 'run-1', events: list } });

      await act(async () => {
        events([{ type: 'run:start', flow: pathname, iterationCount: 1 }]);
      });
      Object.assign(held, workspaceSuite([record(pathname, 'failed')]));
      await act(async () => {
        events([{ type: 'run:end', result: { status: 'failed', summary: {}, iterations: [] } }]);
      });

      fireEvent.click(screen.getByTestId('flows-header-actions'));

      expect(await screen.findByTestId('flow-suite-open')).toBeInTheDocument();
      expect(screen.getByTestId('flow-rerun-failed')).toHaveTextContent('Rerun failed flows (1)');
    });

    /**
     * "Failed" is everything that did not pass. An `invalid` flow fails validation again immediately
     * and cheaply, and excluding it would let a mistyped selection shrink on every retry.
     */
    it('counts cancelled and invalid beside failed', async () => {
      listing(workspaceSuite([
        record('/home/dev/workspace-one/flows/a.flow.yml', 'failed'),
        record('/home/dev/workspace-one/flows/b.flow.yml', 'cancelled'),
        record('/home/dev/workspace-one/flows/c.flow.yml', 'invalid'),
        record('/home/dev/workspace-one/flows/d.flow.yml', 'passed')
      ]));

      await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-rerun-failed')).toHaveTextContent('Rerun failed flows (3)');
    });

    /** "Nothing to retry" is an answer; an absent control is not one. */
    it('is disabled, and does nothing, when the last suite passed entirely', async () => {
      listing(workspaceSuite([record('/home/dev/workspace-one/flows/checkout.flow.yml', 'passed')]));

      await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });

      const item = screen.getByTestId('flow-rerun-failed').closest('[role="menuitem"]');
      expect(item).toHaveAttribute('aria-disabled', 'true');

      fireEvent.click(item);

      await waitFor(() => expect(invoke).toHaveBeenCalled());
      expect(invoke).not.toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything());
    });

    /** With nothing ever run in the scopes on show there is no suite a retry could name. */
    it('is not offered when nothing has run', async () => {
      listing({});

      // Folders, so the overflow menu is drawn at all and the absence being asserted is the item's.
      renderSection({
        flows: [...workspaceFlows, flowIn('/home/dev/workspace-one', 'company/nested.flow.yml')],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      fireEvent.click(await screen.findByTestId('flows-header-actions'));

      expect(screen.queryByTestId('flow-rerun-failed')).not.toBeInTheDocument();
      expect(screen.getByTestId('flows-header-actions-menu-expand-folders')).toBeInTheDocument();
    });

    /**
     * A collection's flows record their runs under the collection's own capture root, so the suite
     * the reader last ran is as likely to be one of those as one of the workspace's.
     */
    it('takes the newest suite across the workspace and its collections', async () => {
      listing({
        '/home/dev/workspace-one': [suite({
          dir: '/home/dev/workspace-one/.bruno-runs/suite-1',
          startedAt: '2026-02-03T09:00:00.000Z',
          flows: [record('/home/dev/workspace-one/flows/refund.flow.yml', 'failed')]
        })],
        '/home/dev/payments': [suite({
          dir: '/home/dev/payments/.bruno-runs/suite-9',
          startedAt: '2026-02-03T11:00:00.000Z',
          flows: [
            record('/home/dev/payments/flows/invoice.flow.yml', 'failed'),
            record('/home/dev/payments/flows/credit.flow.yml', 'cancelled')
          ]
        })]
      });

      await openMenu({
        flows: workspaceFlows,
        workspaces,
        activeWorkspaceUid: 'one',
        collections: [{ pathname: '/home/dev/payments' }]
      });

      expect(screen.getByTestId('flow-rerun-failed')).toHaveTextContent('Rerun failed flows (2)');

      fireEvent.click(screen.getByTestId('flow-rerun-failed'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-run-suite');
      // A collection scope is one whose root is a loaded collection — the pairing the watcher records.
      expect(request.scope).toEqual({ workspaceRoot: '/home/dev/payments', collectionRoot: '/home/dev/payments' });
      expect(request.retryOf).toBe('suite-9');
    });

    /** 001 §12.6: the file still skips a skipped flow, so a rerun could not change its outcome. */
    it('leaves skipped flows out of the count', async () => {
      listing(workspaceSuite([
        record('/home/dev/workspace-one/flows/a.flow.yml', 'failed'),
        record('/home/dev/workspace-one/flows/b.flow.yml', 'skipped'),
        record('/home/dev/workspace-one/flows/c.flow.yml', 'passed')
      ]));

      await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-rerun-failed')).toHaveTextContent('Rerun failed flows (1)');
    });

    it('sends only the flows that did not pass, in the roster\'s order', async () => {
      listing(workspaceSuite([
        record('/home/dev/workspace-one/flows/checkout.flow.yml', 'failed'),
        record('/home/dev/workspace-one/flows/passing.flow.yml', 'passed'),
        record('/home/dev/workspace-one/flows/refund.flow.yml', 'invalid')
      ]));

      await openMenu({
        flows: workspaceFlows,
        workspaces,
        activeWorkspaceUid: 'one',
        // §12.5: a flow's params are typed into its run panel, and a retry runs it with what it holds.
        configurations: { '/home/dev/workspace-one/flows/checkout.flow.yml': { params: { email: 'qa@example.com', token: '  ' } } }
      });

      fireEvent.click(screen.getByTestId('flow-rerun-failed'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything()));
      const [, request] = invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-run-suite');
      expect(request.flows).toEqual([
        { entry: '/home/dev/workspace-one/flows/checkout.flow.yml', params: { email: 'qa@example.com' } },
        { entry: '/home/dev/workspace-one/flows/refund.flow.yml', params: {} }
      ]);
      expect(request.scope).toEqual({ workspaceRoot: '/home/dev/workspace-one', collectionRoot: undefined });
      expect(request.retryOf).toBe('suite-2');
      expect(request.suiteId).toEqual(expect.any(String));
    });

    // §4.1b: a rerun reads each flow from its file too, so an open draft of a rerun flow is saved first.
    it('saves the open draft of a flow it reruns before the suite starts', async () => {
      const refund = '/home/dev/workspace-one/flows/refund.flow.yml';
      listing(workspaceSuite([record(refund, 'failed')]));

      await openMenu({
        flows: workspaceFlows,
        workspaces,
        activeWorkspaceUid: 'one',
        sources: { [refund]: { content: 'version: 1\n# fixed\n', saved: 'version: 1\n', parses: true } }
      });
      fireEvent.click(screen.getByTestId('flow-rerun-failed'));

      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything()));
      const channels = invoke.mock.calls.map(([channel]) => channel);
      expect(channels.indexOf('renderer:flow-write-source')).toBeGreaterThan(-1);
      expect(channels.indexOf('renderer:flow-write-source')).toBeLessThan(channels.indexOf('renderer:flow-run-suite'));
    });

    /**
     * A roster rebuilt from run directories cannot name a flow that never ran, so it can only
     * under-count — and hiding the action would trade a retry of the failures it does name for none.
     */
    it('offers a partial roster on the same terms', async () => {
      listing(workspaceSuite([record('/home/dev/workspace-one/flows/refund.flow.yml', 'failed')], { partial: true }));

      await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one' });

      const item = screen.getByTestId('flow-rerun-failed');
      expect(item).toHaveTextContent('Rerun failed flows (1)');
      expect(item.closest('[role="menuitem"]')).toHaveAttribute('aria-disabled', 'false');
    });

    /**
     * While a suite runs there is one suite directory being written, so starting a second is not a
     * state to offer — the entry is the way to stop the one in flight.
     */
    describe('while a suite is running', () => {
      const running = {
        suiteId: 'suite-live',
        startedAt: '2026-02-03T12:00:00.000Z',
        state: 'running',
        flows: [
          { entry: '/home/dev/workspace-one/flows/a.flow.yml', id: 'a', name: 'A', state: 'done', outcome: 'failed' },
          { entry: '/home/dev/workspace-one/flows/b.flow.yml', id: 'b', name: 'B', state: 'running' },
          { entry: '/home/dev/workspace-one/flows/c.flow.yml', id: 'c', name: 'C', state: 'pending' }
        ]
      };

      beforeEach(() => {
        listing(workspaceSuite([record('/home/dev/workspace-one/flows/a.flow.yml', 'failed')]));
      });

      it('reads how far along it is without opening anything', () => {
        renderSection({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one', suiteRun: running });

        expect(screen.getByTestId('flow-suite-progress')).toHaveTextContent('1 / 3');
      });

      it('offers Cancel in place of another retry', async () => {
        await openMenu({ flows: workspaceFlows, workspaces, activeWorkspaceUid: 'one', suiteRun: running });

        expect(screen.getByTestId('flow-suite-cancel')).toBeInTheDocument();
        expect(screen.queryByTestId('flow-rerun-failed')).not.toBeInTheDocument();
      });

      it('stops the suite by its id, and says so once the host has', async () => {
        const { store } = await openMenu({
          flows: workspaceFlows,
          workspaces,
          activeWorkspaceUid: 'one',
          suiteRun: running
        });

        fireEvent.click(screen.getByTestId('flow-suite-cancel'));

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-cancel-suite', { suiteId: 'suite-live' }));
        await waitFor(() => expect(store.getState().flows.suiteRun.state).toBe('cancelled'));
      });

      /** Nothing is running once it has stopped, so the progress goes with it. */
      it('shows no progress for a suite that has finished', () => {
        renderSection({
          flows: workspaceFlows,
          workspaces,
          activeWorkspaceUid: 'one',
          suiteRun: { ...running, state: 'complete' }
        });

        expect(screen.queryByTestId('flow-suite-progress')).not.toBeInTheDocument();
      });
    });
  });

  /**
   * 002 §4.6. The data a flow reads through `!file`, `bodyFile` and `dataset:` — listed last, because
   * the section answers "what can I run here" from the top down and a fixture is an input rather than
   * anything that runs.
   */
  describe('fixtures (§4.6)', () => {
    const fixtureIn = (workspaceRoot, relativePath, collectionRoot) => ({
      pathname: `${collectionRoot || workspaceRoot}/flows/fixtures/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot,
      collectionRoot,
      fixture: true
    });

    const withFixtures = [
      flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
      flowIn('/home/dev/workspace-one', 'login.flow.yml', undefined, { library: true }),
      {
        pathname: '/home/dev/workspace-one/flows/scripts/text.js',
        filename: 'text.js',
        workspaceRoot: '/home/dev/workspace-one',
        script: true
      },
      fixtureIn('/home/dev/workspace-one', 'catalog.json')
    ];

    const rowOrder = () =>
      [...document.querySelectorAll('.flow-subgroup-label, .flow-row')].map((element) =>
        (element.classList.contains('flow-row') ? element.dataset.testid : element.textContent));

    it('lists them last, under their own label', () => {
      renderSection({ flows: withFixtures, workspaces, activeWorkspaceUid: 'one' });

      expect(rowOrder()).toEqual([
        'flow-row-checkout.flow.yml',
        'Libraries',
        'flow-row-login.flow.yml',
        'Scripts',
        'flow-row-text.js',
        'Fixtures',
        'flow-row-catalog.json'
      ]);
    });

    it('labels nothing when a scope has no fixtures', () => {
      renderSection({ flows, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.queryByTestId('flow-subgroup-fixtures')).not.toBeInTheDocument();
    });

    it('is listed by its filename', () => {
      renderSection({ flows: withFixtures, workspaces, activeWorkspaceUid: 'one' });

      expect(screen.getByTestId('flow-row-catalog.json')).toHaveTextContent('catalog.json');
    });

    it('opens the fixture in its own editor tab, named by its file', () => {
      const { store } = renderSection({ flows: withFixtures, workspaces, activeWorkspaceUid: 'one' });

      fireEvent.click(screen.getByTestId('flow-row-catalog.json'));

      expect(store.getState().tabs.tabs).toEqual([
        expect.objectContaining({
          type: 'flow-fixture',
          pathname: '/home/dev/workspace-one/flows/fixtures/catalog.json',
          tabName: 'catalog.json'
        })
      ]);
    });

    /**
     * Neither of §4.3's items means anything for a data file, and §4.5's rename does not either: a
     * fixture is named by the path written into every flow that reads it, and nothing here rewrites
     * those.
     */
    it('carries a row menu holding the reveal alone', () => {
      renderSection({ flows: [fixtureIn('/home/dev/workspace-one', 'catalog.json')], workspaces, activeWorkspaceUid: 'one' });

      openRowMenu('catalog.json');

      expect(screen.getByTestId('flow-reveal-catalog.json')).toBeInTheDocument();
      expect(document.querySelectorAll('.dropdown-item')).toHaveLength(1);
    });

    /** §4.6's folders are counted from `flows/fixtures/`, so the label is not restated as a row. */
    it('folds a nested fixture from the fixtures directory', () => {
      renderSection({
        flows: [fixtureIn('/home/dev/workspace-one', 'orders/large.json')],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(screen.queryByTestId('flow-folder-fixtures')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('flow-folder-orders'));

      expect(screen.getByTestId('flow-row-orders/large.json')).toBeInTheDocument();
    });
  });

  /**
   * 002 §4.1b. The box narrows the listing, and it narrows it on the engine's own `terms` — so it
   * selects the flows `bru flow run --grep` would, including on text no row displays.
   */
  describe('searching the listing (§4.1b)', () => {
    const workspaceRoot = '/home/dev/workspace-one';

    const flowAt = (relativePath, terms, extra = {}) => ({
      pathname: `${workspaceRoot}/flows/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot,
      terms,
      ...extra
    });

    const searchable = [
      flowAt('checkout.flow.yml', ['flows/checkout', 'Checkout the basket', 'smoke']),
      flowAt('refund.flow.yml', ['flows/refund', 'Refund an order', 'Read the ledger entry'])
    ];

    const search = (text) => fireEvent.change(screen.getByTestId('flows-search'), { target: { value: text } });

    beforeEach(() => {
      window.ipcRenderer = { invoke: jest.fn(async () => []) };
    });

    it('keeps the flows the text matches, and drops the rest', () => {
      renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

      search('refund');

      expect(screen.getByTestId('flow-row-refund.flow.yml')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-row-checkout.flow.yml')).not.toBeInTheDocument();
    });

    /**
     * The row shows one sentence about a flow and the terms carry everything it can be selected by,
     * which is the whole point: a tag is how a suite is named on the command line, and a box that
     * could not find one would disagree with `--grep` about what the workspace holds.
     */
    it('matches a tag the row never shows', () => {
      renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

      search('smoke');

      const row = screen.getByTestId('flow-row-checkout.flow.yml');
      expect(row).toBeInTheDocument();
      expect(row).not.toHaveTextContent('smoke');
      expect(screen.queryByTestId('flow-row-refund.flow.yml')).not.toBeInTheDocument();
    });

    it('matches a step\'s name', () => {
      renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

      search('ledger');

      expect(screen.getByTestId('flow-row-refund.flow.yml')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-row-checkout.flow.yml')).not.toBeInTheDocument();
    });

    /** Tags and case ids are typed in whatever case, and an exact-case miss is an unexplained miss. */
    it('ignores case, the way --grep does', () => {
      renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

      search('CHECKOUT THE BASKET');

      expect(screen.getByTestId('flow-row-checkout.flow.yml')).toBeInTheDocument();
    });

    /**
     * The box is a search field, not a regex field. An unescaped pattern would either fail to
     * compile on the parenthesis or quietly match text the author did not type.
     */
    describe('a pattern typed literally', () => {
      const metacharacters = [
        flowAt('payments.flow.yml', ['flows/payments', 'payments (v2)']),
        flowAt('any.flow.yml', ['flows/any', 'axb'])
      ];

      it('finds the flow whose name holds the metacharacters', () => {
        renderSection({ flows: metacharacters, workspaces, activeWorkspaceUid: 'one' });

        search('payments (v2)');

        expect(screen.getByTestId('flow-row-payments.flow.yml')).toBeInTheDocument();
      });

      it('does not let a dot stand for any character', () => {
        renderSection({ flows: metacharacters, workspaces, activeWorkspaceUid: 'one' });

        search('a.b');

        expect(screen.queryByTestId('flow-row-any.flow.yml')).not.toBeInTheDocument();
      });
    });

    /**
     * §4.1a's folders are derived from the flows that survived, so a folder emptied by the search
     * goes with them — an empty folder row is an invitation to open something that holds nothing.
     */
    describe('the folders of a filtered listing', () => {
      const nested = [
        flowAt('company/create.flow.yml', ['flows/company/create', 'Create a company']),
        flowAt('checkout.flow.yml', ['flows/checkout', 'Checkout the basket'])
      ];

      it('drops one whose flows all went', () => {
        renderSection({ flows: nested, workspaces, activeWorkspaceUid: 'one' });
        expect(screen.getByTestId('flow-folder-company')).toBeInTheDocument();

        search('checkout');

        expect(screen.queryByTestId('flow-folder-company')).not.toBeInTheDocument();
      });

      /** A match hidden behind a fold answers a search with a directory to open. */
      it('draws what is left open', () => {
        renderSection({ flows: nested, workspaces, activeWorkspaceUid: 'one' });
        expect(screen.queryByTestId('flow-row-company/create.flow.yml')).not.toBeInTheDocument();

        search('company');

        expect(screen.getByTestId('flow-row-company/create.flow.yml')).toBeInTheDocument();
      });

      /** The fold is narrowed, not forgotten: clearing the box restores what was open before. */
      it('folds it again once the box is cleared', () => {
        renderSection({ flows: nested, workspaces, activeWorkspaceUid: 'one' });

        search('company');
        search('');

        expect(screen.getByTestId('flow-folder-company')).toBeInTheDocument();
        expect(screen.queryByTestId('flow-row-company/create.flow.yml')).not.toBeInTheDocument();
      });
    });

    /**
     * §4.5's scripts and §4.6's fixtures have no `meta:` for the watcher to read and arrive with no
     * terms, so they are matched on the name their row shows and their `use:` or `!file` names them by.
     */
    describe('scripts and fixtures', () => {
      const helpers = [
        flowAt('checkout.flow.yml', ['flows/checkout', 'Checkout the basket']),
        {
          pathname: `${workspaceRoot}/flows/scripts/ledger.js`,
          filename: 'ledger.js',
          workspaceRoot,
          script: true
        },
        {
          pathname: `${workspaceRoot}/flows/fixtures/catalog.json`,
          filename: 'catalog.json',
          workspaceRoot,
          fixture: true
        }
      ];

      it('keeps the one whose filename matches', () => {
        renderSection({ flows: helpers, workspaces, activeWorkspaceUid: 'one' });

        search('catalog');

        expect(screen.getByTestId('flow-row-catalog.json')).toBeInTheDocument();
        expect(screen.queryByTestId('flow-row-ledger.js')).not.toBeInTheDocument();
        expect(screen.queryByTestId('flow-row-checkout.flow.yml')).not.toBeInTheDocument();
      });

      /** A label over nothing is a heading for a list the search emptied. */
      it('takes the Scripts label with the last script', () => {
        renderSection({ flows: helpers, workspaces, activeWorkspaceUid: 'one' });
        expect(screen.getByTestId('flow-subgroup-scripts')).toBeInTheDocument();

        search('catalog');

        expect(screen.queryByTestId('flow-subgroup-scripts')).not.toBeInTheDocument();
      });
    });

    describe('a search that matched nothing', () => {
      it('says so, rather than reading as a workspace with no flows', () => {
        renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

        search('nothing here');

        expect(screen.getByText('No flows match the search')).toBeInTheDocument();
      });

      /** A box that took itself away with the last row it matched would leave a filter in force. */
      it('keeps the box, so the search can be cleared', () => {
        renderSection({ flows: searchable, workspaces, activeWorkspaceUid: 'one' });

        search('nothing here');
        expect(screen.getByTestId('flows-search')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('flows-search-clear'));

        expect(screen.getByTestId('flow-row-checkout.flow.yml')).toBeInTheDocument();
        expect(screen.getByTestId('flow-row-refund.flow.yml')).toBeInTheDocument();
      });
    });
  });

  /**
   * 002 §4.1b's play button: what the search is showing, run as one suite. Its progress and its
   * Cancel are §10's, already in the header — this adds a way to start a suite, and not a second way
   * to watch or stop one.
   */
  describe('running what the search is showing (§4.1b)', () => {
    const flowAt = (root, relativePath, terms, extra = {}) => ({
      pathname: `${root}/flows/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot: root === '/home/dev/payments' ? root : '/home/dev/workspace-one',
      collectionRoot: root === '/home/dev/payments' ? root : undefined,
      terms,
      ...extra
    });

    const spanning = [
      flowAt('/home/dev/workspace-one', 'checkout.flow.yml', ['flows/checkout', 'Checkout', 'smoke']),
      flowAt('/home/dev/workspace-one', 'login.flow.yml', ['flows/login', 'Log in'], { library: true }),
      flowAt('/home/dev/payments', 'refund.flow.yml', ['flows/refund', 'Refund', 'smoke'])
    ];

    let invoke;
    beforeEach(() => {
      invoke = jest.fn(async () => []);
      window.ipcRenderer = { invoke };
    });

    const runRequest = async () => {
      fireEvent.click(screen.getByTestId('flows-header-run'));
      await waitFor(() => expect(invoke).toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything()));
      return invoke.mock.calls.find(([channel]) => channel === 'renderer:flow-run-suite')[1];
    };

    /**
     * A selection spans a workspace and its collections, so each entry says which scope it belongs
     * to; the suite's own scope is the first listed flow's, which is what owns the directory.
     */
    it('sends every listed flow with its own scope, and the first one\'s as the suite\'s', async () => {
      renderSection({
        flows: spanning,
        workspaces,
        activeWorkspaceUid: 'one',
        collections: [{ pathname: '/home/dev/payments' }],
        // §12.5: a flow runs with what its own panel is holding, the way a retry of it would.
        configurations: {
          '/home/dev/workspace-one/flows/checkout.flow.yml': { params: { email: 'qa@example.com', token: '  ' } }
        }
      });

      const request = await runRequest();

      expect(request.scope).toEqual({ workspaceRoot: '/home/dev/workspace-one', collectionRoot: undefined });
      expect(request.flows).toEqual([
        {
          entry: '/home/dev/workspace-one/flows/checkout.flow.yml',
          scope: { workspaceRoot: '/home/dev/workspace-one', collectionRoot: undefined },
          params: { email: 'qa@example.com' }
        },
        {
          entry: '/home/dev/payments/flows/refund.flow.yml',
          scope: { workspaceRoot: '/home/dev/payments', collectionRoot: '/home/dev/payments' },
          params: {}
        }
      ]);
      expect(request.suiteId).toEqual(expect.any(String));
    });

    /**
     * The host reads each flow from its file, so an edit still in a tab's draft would not be what
     * the suite runs. The suite saves it first, as the tab's *Save & run* does.
     */
    describe('open drafts', () => {
      const checkout = '/home/dev/workspace-one/flows/checkout.flow.yml';
      const refund = '/home/dev/payments/flows/refund.flow.yml';
      const writes = () => invoke.mock.calls.filter(([channel]) => channel === 'renderer:flow-write-source').map(([, request]) => request);

      beforeEach(() => {
        toast.mockClear();
        toast.error.mockClear();
      });

      it('writes a draft that parses before the suite starts', async () => {
        const { store } = renderSection({
          flows: spanning,
          workspaces,
          activeWorkspaceUid: 'one',
          collections: [{ pathname: '/home/dev/payments' }],
          sources: { [checkout]: { content: 'version: 1\n# edited\n', saved: 'version: 1\n', parses: true } }
        });

        await runRequest();

        expect(writes()).toEqual([
          { entry: checkout, scope: { workspaceRoot: '/home/dev/workspace-one', collectionRoot: undefined }, content: 'version: 1\n# edited\n' }
        ]);
        const channels = invoke.mock.calls.map(([channel]) => channel);
        expect(channels.indexOf('renderer:flow-write-source')).toBeLessThan(channels.indexOf('renderer:flow-run-suite'));
        expect(store.getState().flows.sources[checkout].saved).toBe('version: 1\n# edited\n');
        expect(toast).not.toHaveBeenCalled();
      });

      it('leaves a draft that does not parse, runs the suite, and says which file ran as saved', async () => {
        renderSection({
          flows: spanning,
          workspaces,
          activeWorkspaceUid: 'one',
          collections: [{ pathname: '/home/dev/payments' }],
          sources: { [refund]: { content: 'version: 1\nsteps: [\n', saved: 'version: 1\n', parses: false } }
        });

        await runRequest();

        expect(writes()).toEqual([]);
        await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('refund.flow.yml')));
      });

      it('does not start the suite when a draft cannot be written', async () => {
        invoke = jest.fn(async (channel) => {
          if (channel === 'renderer:flow-write-source') throw new Error('EACCES: permission denied');
          return [];
        });
        window.ipcRenderer = { invoke };
        renderSection({
          flows: spanning,
          workspaces,
          activeWorkspaceUid: 'one',
          collections: [{ pathname: '/home/dev/payments' }],
          sources: { [checkout]: { content: 'version: 1\n# edited\n', saved: 'version: 1\n', parses: true } }
        });

        fireEvent.click(screen.getByTestId('flows-header-run'));

        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('EACCES: permission denied'));
        expect(invoke).not.toHaveBeenCalledWith('renderer:flow-run-suite', expect.anything());
      });
    });

    /**
     * 003 §2's flow count. It is set in the overflow menu because the header is a row of icon
     * buttons, and read off the play button because a setting behind a menu with nothing saying its
     * current value is one nobody trusts.
     */
    describe('how many flows at once', () => {
      const chooseCount = (count) => {
        fireEvent.click(screen.getByTestId('flows-header-actions'));
        fireEvent.click(screen.getByTestId(`flow-parallel-${count}`));
      };

      beforeEach(() => localStorage.clear());

      it('sends nothing when it is one, which is what the host already defaults to', async () => {
        renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });

        const request = await runRequest();

        expect(request).not.toHaveProperty('parallel');
      });

      it('sends the chosen count, and says it on the button that uses it', async () => {
        renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });
        expect(screen.getByTestId('flows-header-run')).toHaveAttribute('title', 'Run 2 flows');

        chooseCount(4);

        // The label is the only place the value is visible without opening the menu again.
        expect(screen.getByTestId('flows-header-run')).toHaveAttribute('title', 'Run 2 flows, 4 at a time');
        expect(await runRequest()).toMatchObject({ parallel: 4 });
      });

      /** A throughput fact about this machine, not about a project — so it outlives the section. */
      it('is remembered across a remount', async () => {
        const { unmount } = renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });
        chooseCount(2);
        unmount();

        renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });

        expect(screen.getByTestId('flows-header-run')).toHaveAttribute('title', 'Run 2 flows, 2 at a time');
      });

      it('marks the count in force rather than dropping it from the list', () => {
        renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });

        fireEvent.click(screen.getByTestId('flows-header-actions'));

        // Dropping the chosen row would renumber the list under the cursor every time it was used.
        expect(screen.getByTestId('flow-parallel-1').closest('[data-testid]')).toBeInTheDocument();
        expect(screen.getByTestId('flow-parallel-8')).toBeInTheDocument();
      });
    });

    /** 001 §12.5 keeps a library out of a glob run: it runs only once its params have been typed. */
    it('leaves the libraries out', async () => {
      renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });

      const request = await runRequest();

      expect(request.flows.map((flow) => flow.entry)).not.toContain('/home/dev/workspace-one/flows/login.flow.yml');
    });

    it('runs what the search left, and says how many that is', async () => {
      renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });
      expect(screen.getByTestId('flows-header-run')).toHaveAttribute('title', 'Run 2 flows');

      fireEvent.change(screen.getByTestId('flows-search'), { target: { value: 'checkout' } });

      expect(screen.getByTestId('flows-header-run')).toHaveAttribute('title', 'Run 1 flow');
      const request = await runRequest();
      expect(request.flows.map((flow) => flow.entry)).toEqual([
        '/home/dev/workspace-one/flows/checkout.flow.yml'
      ]);
    });

    /**
     * "Nothing to run" is an answer, and the two ways to reach it are undone by different gestures —
     * so the control says which one this is rather than being merely dim.
     */
    it('is disabled, and blames the search, when nothing matched', () => {
      renderSection({ flows: spanning, workspaces, activeWorkspaceUid: 'one' });

      fireEvent.change(screen.getByTestId('flows-search'), { target: { value: 'nothing here' } });

      const run = screen.getByTestId('flows-header-run');
      expect(run).toBeDisabled();
      expect(run).toHaveAttribute('title', 'No flows match the search');
    });

    it('is disabled when a scope holds nothing but libraries', () => {
      renderSection({
        flows: [flowAt('/home/dev/workspace-one', 'login.flow.yml', ['flows/login'], { library: true })],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      const run = screen.getByTestId('flows-header-run');
      expect(run).toBeDisabled();
      expect(run).toHaveAttribute('title', 'No flows to run');
    });

    /** The header already holds that suite's progress and the Cancel that stops it. */
    it('gives way to §10\'s progress while a suite runs', () => {
      renderSection({
        flows: spanning,
        workspaces,
        activeWorkspaceUid: 'one',
        suiteRun: {
          suiteId: 'suite-live',
          state: 'running',
          flows: [{ entry: '/home/dev/workspace-one/flows/checkout.flow.yml', state: 'running' }]
        }
      });

      expect(screen.queryByTestId('flows-header-run')).not.toBeInTheDocument();
      expect(screen.getByTestId('flow-suite-progress')).toBeInTheDocument();
    });
  });

  /**
   * 001 §8.5's connector file. Not a flow, but it decides what every flow in the scope extracts,
   * which host each binding calls and which credential it carries — and until it was listed the only
   * way to edit it was outside the app.
   */
  describe('the connector file (§8.5)', () => {
    const connectorsIn = (workspaceRoot, collectionRoot) => ({
      pathname: `${collectionRoot || workspaceRoot}/flows/connectors.yml`,
      filename: 'connectors.yml',
      workspaceRoot,
      collectionRoot,
      connectors: true
    });

    const withConnectors = [
      flowIn('/home/dev/workspace-one', 'checkout.flow.yml'),
      flowIn('/home/dev/workspace-one', 'login.flow.yml', undefined, { library: true }),
      connectorsIn('/home/dev/workspace-one')
    ];

    const rowOrder = () =>
      [...document.querySelectorAll('.flow-subgroup-label, .flow-row')].map((element) =>
        (element.classList.contains('flow-row') ? element.dataset.testid : element.textContent));

    it('is listed with the libraries, which is what it is', () => {
      renderSection({ flows: withConnectors, workspaces, activeWorkspaceUid: 'one' });

      expect(rowOrder()).toEqual([
        'flow-row-checkout.flow.yml',
        'Libraries',
        'flow-row-connectors.yml',
        'flow-row-login.flow.yml'
      ]);
    });

    it('gives a scope with no library flows a Libraries section of its own', () => {
      renderSection({
        flows: [flowIn('/home/dev/workspace-one', 'checkout.flow.yml'), connectorsIn('/home/dev/workspace-one')],
        workspaces,
        activeWorkspaceUid: 'one'
      });

      expect(rowOrder()).toEqual(['flow-row-checkout.flow.yml', 'Libraries', 'flow-row-connectors.yml']);
    });

    it('opens it as plain YAML in its own tab', () => {
      const { store } = renderSection({ flows: withConnectors, workspaces, activeWorkspaceUid: 'one' });

      fireEvent.click(screen.getByTestId('flow-row-connectors.yml'));

      expect(store.getState().tabs.tabs).toEqual([
        expect.objectContaining({
          type: 'flow-connectors',
          pathname: '/home/dev/workspace-one/flows/connectors.yml',
          tabName: 'connectors.yml'
        })
      ]);
    });

    /**
     * No `meta:` to edit, and no rename: the engine finds this file by its exact path, so a renamed
     * one is a file the run no longer reads.
     */
    it('carries a row menu holding the reveal alone', () => {
      renderSection({ flows: [connectorsIn('/home/dev/workspace-one')], workspaces, activeWorkspaceUid: 'one' });

      openRowMenu('connectors.yml');

      expect(screen.getByTestId('flow-reveal-connectors.yml')).toBeInTheDocument();
      expect(document.querySelectorAll('.dropdown-item')).toHaveLength(1);
    });
  });

  /** 002 §4.1d — new folders, moves, the reveal, and the row of the active tab. */
  describe('managing files (§4.1d)', () => {
    const root = '/home/dev/workspace-one';
    const nested = (relativePath, extra = {}) => ({
      pathname: `${root}/flows/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot: root,
      ...extra
    });
    const folderAt = (relativePath) => ({ pathname: `${root}/flows/${relativePath}`, workspaceRoot: root });
    const scope = { workspaceRoot: root, collectionRoot: undefined };

    let invoke;

    beforeEach(() => {
      invoke = jest.fn(async () => undefined);
      window.ipcRenderer = { invoke };
    });

    const openFolderMenu = (testId) =>
      fireEvent.click(within(screen.getByTestId(testId)).getByTestId('flow-menu-trigger'));

    describe('empty folders', () => {
      it('draws a folder no file sits in, beside the ones files place', () => {
        renderSection({
          flows: [nested('company/create.flow.yml')],
          folders: [folderAt('company'), folderAt('archive')],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        expect(screen.getByTestId('flow-folder-archive')).toBeInTheDocument();
        expect(screen.getByTestId('flow-folder-company')).toBeInTheDocument();
      });

      it('gives a scope holding only an empty folder its group', () => {
        renderSection({ flows: [], folders: [folderAt('archive')], workspaces, activeWorkspaceUid: 'one' });

        expect(screen.getByTestId('flow-group-Workspace')).toBeInTheDocument();
        expect(screen.getByTestId('flow-folder-archive')).toBeInTheDocument();
      });

      it('draws an empty script folder under the Scripts label', () => {
        renderSection({ flows: [], folders: [folderAt('scripts/auth')], workspaces, activeWorkspaceUid: 'one' });

        expect(screen.getByTestId('flow-subgroup-scripts')).toBeInTheDocument();
        expect(screen.getByTestId('flow-folder-auth')).toBeInTheDocument();
      });

      it('drops empty folders while the search is filtering', () => {
        renderSection({
          flows: [nested('checkout.flow.yml', { terms: ['checkout'] })],
          folders: [folderAt('archive')],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        fireEvent.change(screen.getByTestId('flows-search'), { target: { value: 'check' } });

        expect(screen.queryByTestId('flow-folder-archive')).not.toBeInTheDocument();
      });

      it('ignores the folders of another workspace', () => {
        renderSection({
          flows: [],
          folders: [{ pathname: '/home/dev/workspace-two/flows/other', workspaceRoot: '/home/dev/workspace-two' }],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        expect(screen.queryByTestId('flow-folder-other')).not.toBeInTheDocument();
      });
    });

    describe('new folder', () => {
      const createFolder = async (name) => {
        fireEvent.change(await screen.findByTestId('create-flow-folder-name'), { target: { value: name } });
        fireEvent.click(within(screen.getByTestId('create-flow-folder')).getByRole('button', { name: 'Create' }));
      };

      it('creates one inside a folder, and opens that folder', async () => {
        const { store } = renderSection({ flows: [nested('company/create.flow.yml')], workspaces, activeWorkspaceUid: 'one' });

        openFolderMenu('flow-folder-company');
        fireEvent.click(screen.getByTestId('flow-new-folder-company'));
        await createFolder('billing');

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-create-folder', {
            scope,
            parent: `${root}/flows/company`,
            name: 'billing'
          }));
        await waitFor(() => expect(store.getState().flows.folderExpansion[`flows:${root}/flows/company`]).toBe(true));
      });

      it('creates one at the top of flows/ from the group label', async () => {
        renderSection({ flows: [nested('checkout.flow.yml')], workspaces, activeWorkspaceUid: 'one' });

        openFolderMenu('flow-group-Workspace');
        fireEvent.click(screen.getByTestId('flow-new-folder-Workspace'));
        await createFolder('payments');

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-create-folder', {
            scope,
            parent: `${root}/flows`,
            name: 'payments'
          }));
      });

      it.each([
        ['scripts', nested('scripts/sign.js', { script: true })],
        ['fixtures', nested('fixtures/catalog.json', { fixture: true })]
      ])('creates one at the top of flows/%s from its label', async (bucket, entry) => {
        renderSection({ flows: [entry], workspaces, activeWorkspaceUid: 'one' });

        openFolderMenu(`flow-subgroup-${bucket}`);
        fireEvent.click(screen.getByTestId(`flow-new-folder-subgroup-${bucket}`));
        await createFolder('shared');

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-create-folder', {
            scope,
            parent: `${root}/flows/${bucket}`,
            name: 'shared'
          }));
      });

      it('draws a new empty script folder under the Scripts label', () => {
        renderSection({
          flows: [nested('scripts/sign.js', { script: true })],
          folders: [folderAt('scripts/shared')],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        expect(screen.getByTestId('flow-folder-shared')).toBeInTheDocument();
      });

      /**
       * Libraries sit in `flows/` itself, so the folder goes there — and is remembered as a libraries
       * folder, because the disk cannot say so.
       */
      it('creates one in flows/ from the Libraries label, and draws it under that label', async () => {
        const created = `${root}/flows/auth`;
        invoke.mockImplementation(async (channel) => (channel === 'renderer:flow-create-folder' ? created : undefined));
        const { store } = renderSection({
          flows: [nested('login.flow.yml', { library: true })],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        openFolderMenu('flow-subgroup-libraries');
        fireEvent.click(screen.getByTestId('flow-new-folder-subgroup-libraries'));
        await createFolder('auth');

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-create-folder', { scope, parent: `${root}/flows`, name: 'auth' }));
        await waitFor(() => expect(store.getState().flows.libraryFolders).toEqual([created]));

        // The watcher's report of the new folder.
        store.dispatch(flowFolderUpdated({ event: 'addDir', entry: folderAt('auth') }));

        const folderRow = await screen.findByTestId('flow-folder-auth');
        expect(folderRow.closest('.flow-subgroup').querySelector('[data-testid="flow-subgroup-libraries"]')).not.toBeNull();
      });

      it('draws an empty folder in flows/ under the flows when nothing chose the libraries', () => {
        renderSection({
          flows: [nested('login.flow.yml', { library: true })],
          folders: [folderAt('auth')],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        expect(screen.getByTestId('flow-folder-auth').closest('.flow-subgroup').querySelector('.flow-subgroup-label')).toBeNull();
      });

      it('refuses a name upstream refuses, before asking the host', async () => {
        renderSection({ flows: [nested('checkout.flow.yml')], workspaces, activeWorkspaceUid: 'one' });

        openFolderMenu('flow-group-Workspace');
        fireEvent.click(screen.getByTestId('flow-new-folder-Workspace'));
        await createFolder('bad/name');

        expect(await screen.findByText(/invalid|not allowed|cannot/i)).toBeInTheDocument();
        expect(invoke).not.toHaveBeenCalledWith('renderer:flow-create-folder', expect.anything());
      });
    });

    describe('reveal', () => {
      it('reveals a flow file through the host', async () => {
        renderSection({ flows: [nested('checkout.flow.yml')], workspaces, activeWorkspaceUid: 'one' });

        openRowMenu('checkout.flow.yml');
        fireEvent.click(screen.getByTestId('flow-reveal-checkout.flow.yml'));

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-reveal', { scope, pathname: `${root}/flows/checkout.flow.yml` }));
      });

      it('reveals a folder by its directory', async () => {
        renderSection({ flows: [nested('company/create.flow.yml')], workspaces, activeWorkspaceUid: 'one' });

        openFolderMenu('flow-folder-company');
        fireEvent.click(screen.getByTestId('flow-reveal-folder-company'));

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-reveal', { scope, pathname: `${root}/flows/company` }));
      });
    });

    describe('the active tab', () => {
      const tab = (type, pathname) => ({ uid: `${type}-tab`, type, pathname, collectionUid: 'c', tabName: 'x' });

      it('marks the row of the active flow tab, whatever view of the file it is', () => {
        renderSection({
          flows: [nested('checkout.flow.yml'), nested('refund.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one',
          tabs: [tab('flow-yaml', `${root}/flows/checkout.flow.yml`)],
          activeTabUid: 'flow-yaml-tab'
        });

        expect(screen.getByTestId('flow-row-checkout.flow.yml')).toHaveClass('is-active');
        expect(screen.getByTestId('flow-row-refund.flow.yml')).not.toHaveClass('is-active');
      });

      it('marks nothing while a tab that is not a flow is active', () => {
        renderSection({
          flows: [nested('checkout.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one',
          tabs: [tab('http-request', `${root}/flows/checkout.flow.yml`)],
          activeTabUid: 'http-request-tab'
        });

        expect(screen.getByTestId('flow-row-checkout.flow.yml')).not.toHaveClass('is-active');
      });

      it('opens the folders the active row sits in, and lets the reader close them again', () => {
        renderSection({
          flows: [nested('company/billing/invoice.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one',
          tabs: [tab('flow', `${root}/flows/company/billing/invoice.flow.yml`)],
          activeTabUid: 'flow-tab'
        });

        expect(screen.getByTestId('flow-row-company/billing/invoice.flow.yml')).toHaveClass('is-active');

        fireEvent.click(screen.getByTestId('flow-folder-company'));

        expect(screen.queryByTestId('flow-row-company/billing/invoice.flow.yml')).not.toBeInTheDocument();
      });
    });

    /**
     * The drop is driven through react-dnd's HTML5 backend with the events a browser sends. jsdom has
     * no `DataTransfer`, so each event carries the part of one the backend reads.
     */
    describe('moving a file', () => {
      const dataTransfer = () => ({ setData: () => {}, getData: () => '', types: [], dropEffect: 'move', effectAllowed: 'all' });

      const drag = (source, target) => {
        const transfer = dataTransfer();
        fireEvent.dragStart(source, { dataTransfer: transfer });
        fireEvent.dragEnter(target, { dataTransfer: transfer });
        fireEvent.dragOver(target, { dataTransfer: transfer });
        fireEvent.drop(target, { dataTransfer: transfer });
        fireEvent.dragEnd(source, { dataTransfer: transfer });
      };

      it('moves a flow into a folder through the host', async () => {
        invoke.mockImplementation(async (channel) =>
          (channel === 'renderer:flow-move' ? `${root}/flows/company/checkout.flow.yml` : undefined));
        renderSection({
          flows: [nested('checkout.flow.yml'), nested('company/create.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one'
        });

        drag(screen.getByTestId('flow-row-checkout.flow.yml'), screen.getByTestId('flow-folder-company'));

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-move', {
            entry: `${root}/flows/checkout.flow.yml`,
            scope,
            directory: `${root}/flows/company`
          }));
      });

      it('moves a flow out of its folder when it is dropped on the group label', async () => {
        renderSection({ flows: [nested('company/create.flow.yml')], folders: [], workspaces, activeWorkspaceUid: 'one' });
        fireEvent.click(screen.getByTestId('flow-folder-company'));

        drag(screen.getByTestId('flow-row-company/create.flow.yml'), screen.getByTestId('flow-group-Workspace'));

        await waitFor(() =>
          expect(invoke).toHaveBeenCalledWith('renderer:flow-move', {
            entry: `${root}/flows/company/create.flow.yml`,
            scope,
            directory: `${root}/flows`
          }));
      });

      it('does not ask the host to move a flow into the folder it is already in', async () => {
        renderSection({ flows: [nested('company/create.flow.yml')], workspaces, activeWorkspaceUid: 'one' });
        fireEvent.click(screen.getByTestId('flow-folder-company'));

        drag(screen.getByTestId('flow-row-company/create.flow.yml'), screen.getByTestId('flow-folder-company'));

        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(invoke).not.toHaveBeenCalledWith('renderer:flow-move', expect.anything());
      });

      it('refuses to move a flow over unsaved YAML', async () => {
        const pathname = `${root}/flows/checkout.flow.yml`;
        renderSection({
          flows: [nested('checkout.flow.yml'), nested('company/create.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one',
          sources: { [pathname]: { content: 'version: 1\n# edited', saved: 'version: 1\n' } }
        });

        drag(screen.getByTestId('flow-row-checkout.flow.yml'), screen.getByTestId('flow-folder-company'));

        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(invoke).not.toHaveBeenCalledWith('renderer:flow-move', expect.anything());
      });

      it('moves the open tabs of the moved flow with it', async () => {
        const from = `${root}/flows/checkout.flow.yml`;
        const to = `${root}/flows/company/checkout.flow.yml`;
        invoke.mockImplementation(async (channel) => (channel === 'renderer:flow-move' ? to : undefined));
        const { store } = renderSection({
          flows: [nested('checkout.flow.yml', { name: 'Checkout' }), nested('company/create.flow.yml')],
          workspaces,
          activeWorkspaceUid: 'one',
          tabs: [{ uid: 'flow-tab', type: 'flow', pathname: from, collectionUid: 'c', tabName: 'Checkout' }],
          activeTabUid: 'flow-tab'
        });

        drag(screen.getByTestId('flow-row-checkout.flow.yml'), screen.getByTestId('flow-folder-company'));

        await waitFor(() =>
          expect(store.getState().tabs.tabs.map((entry) => [entry.type, entry.pathname, entry.tabName])).toEqual([
            ['flow', to, 'Checkout']
          ]));
      });
    });
  });

  /** The rows are upstream's sidebar rows: indented as its tree is, focusable, and opened from the keyboard. */
  describe('row shape', () => {
    const root = '/home/dev/workspace-one';
    const nested = (relativePath) => ({
      pathname: `${root}/flows/${relativePath}`,
      filename: relativePath.split('/').pop(),
      workspaceRoot: root
    });

    it('draws one indent block per level, starting at one for a row directly in its bucket', () => {
      renderSection({ flows: [nested('checkout.flow.yml'), nested('company/create.flow.yml')], workspaces, activeWorkspaceUid: 'one' });
      fireEvent.click(screen.getByTestId('flow-folder-company'));

      expect(screen.getByTestId('flow-row-checkout.flow.yml').querySelectorAll('.indent-block')).toHaveLength(1);
      expect(screen.getByTestId('flow-folder-company').querySelectorAll('.indent-block')).toHaveLength(1);
      expect(screen.getByTestId('flow-row-company/create.flow.yml').querySelectorAll('.indent-block')).toHaveLength(2);
    });

    it('opens a flow from Enter on its row, and not from a key pressed in its menu', () => {
      const { store } = renderSection({ flows: [nested('checkout.flow.yml')], workspaces, activeWorkspaceUid: 'one' });
      const row = screen.getByTestId('flow-row-checkout.flow.yml');

      fireEvent.keyDown(within(row).getByTestId('flow-menu-trigger'), { key: 'Enter' });
      expect(store.getState().tabs.tabs).toHaveLength(0);

      fireEvent.keyDown(row, { key: 'Enter' });
      expect(store.getState().tabs.tabs.map((tab) => tab.type)).toEqual(['flow']);
    });

    it('marks a focused row the way upstream marks one', () => {
      renderSection({ flows: [nested('checkout.flow.yml')], workspaces, activeWorkspaceUid: 'one' });
      const row = screen.getByTestId('flow-row-checkout.flow.yml');

      fireEvent.focus(row);
      expect(row).toHaveClass('is-keyboard-focused');
      fireEvent.blur(row);
      expect(row).not.toHaveClass('is-keyboard-focused');
    });
  });
});
