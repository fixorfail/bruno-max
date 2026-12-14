import React from 'react';

// The real editor pulls the store in through its CodeMirror setup; these scenarios are about which
// capture the pane asks for and how it reports a read that failed, not about syntax highlighting.
// The real editor is CodeMirror, which jsdom cannot lay out. The `CodeMirror-sizer` wrapper is kept
// because §9's viewport measures its height to size itself, so a mock without one would let that
// measurement silently pass by never running.
jest.mock('components/CodeEditor', () => ({ value }) => (
  <div className="CodeMirror-sizer">
    <pre data-testid="body">{value}</pre>
  </div>
));
jest.mock('providers/Theme', () => ({ useTheme: () => ({ displayedTheme: 'dark' }) }));

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { ThemeProvider } from 'styled-components';
import flowsReducer from 'fork/flows/slice';
import themes from 'themes/index';
import StepDetail, { explainingTab } from './index';

/**
 * 002 §9. The pane must never assert something about the run that it is in no position to know:
 * a capture it could not read is not a step that sent nothing.
 */

const theme = themes.dark || Object.values(themes)[0];
// 001 §13.2 reports `capturePath` on a step whose capture reached disk, and §9 reads one only where
// the run says there is one — a fixture without it is a step that ran and recorded nothing.
const node = { state: 'success', attempts: 1, assertions: [], outputs: {}, capturePath: '/runs/one/login' };

const renderPane = (props) => {
  // `state.app.preferences` is where the code font comes from, exactly as every other
  // CodeEditor consumer reads it.
  const store = configureStore({
    reducer: { flows: flowsReducer, app: () => ({ preferences: { font: {} } }) }
  });
  const tree = (extra) => (
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <StepDetail stepId="login" node={node} running scopeRoot="/w" runDir="/runs/one" {...props} {...extra} />
      </ThemeProvider>
    </Provider>
  );

  const utils = render(tree());
  // `update` is how a scenario advances the run: node state is what the events fold into, and the
  // pane has to react to it rather than to being reopened.
  return { ...utils, update: (extra) => utils.rerender(tree(extra)) };
};

/**
 * The pane opens on the response (§9), so a scenario about what was *sent* asks for that tab the way
 * a reader would.
 */
const openRequest = () => fireEvent.click(screen.getByTestId('flow-step-tab-request'));

describe('StepDetail', () => {
  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn() };
  });

  /**
   * What a reader clicked a step to find out is what came back — the request is the half they wrote
   * and can already read in the flow document. Opening on it made a click on every step the first of
   * two.
   */
  it('opens on the response', () => {
    window.ipcRenderer.invoke.mockResolvedValue({
      response: { status: 200, headers: {}, responseTimeMs: 12 }
    });
    renderPane({ iteration: undefined });

    expect(screen.getByTestId('flow-step-tab-response')).toHaveClass('active');
    expect(screen.getByTestId('flow-step-tab-request')).not.toHaveClass('active');
    // The row still reads in the order the call happened in.
    const tabs = [...document.querySelectorAll('.sheet-tabs button')].map((button) => button.textContent);
    expect(tabs).toEqual(['request', 'response', 'assertions', 'validation']);
  });

  it('asks for the capture the way a non-dataset run wrote it', async () => {
    window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
    renderPane({ iteration: undefined });

    await waitFor(() => expect(window.ipcRenderer.invoke).toHaveBeenCalled());
    // 001 §14.5 nests under `iteration-N` only for a dataset flow; naming iteration 0 for a flow
    // without one reads a directory that was never created, and the step pane then reported the
    // step as having sent nothing.
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:flow-read-capture', {
      scopeRoot: '/w',
      dir: '/runs/one',
      stepId: 'login',
      iteration: undefined,
      attempt: 1
    });
  });

  /**
   * The defect this guards: select a step, then start the run. `run:start` reports the capture
   * directory before any step has written to it, so the pane read immediately, failed, and stayed
   * failed — nothing re-read when the step finished, and reopening the pane was the only cure.
   */
  it('waits for the attempt to finish instead of reading a capture that cannot exist yet', () => {
    renderPane({ iteration: undefined, node: { state: 'running', assertions: [], outputs: {} } });

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(screen.getByText('Attempt 1 has not finished')).toBeInTheDocument();
  });

  it('reads the capture when the step ends, without the pane being reopened', async () => {
    window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
    const { update } = renderPane({ iteration: undefined, node: { state: 'running', assertions: [], outputs: {} } });

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();

    update({ node: { state: 'success', attempts: 1, assertions: [], outputs: {}, capturePath: '/runs/one/login' } });

    await waitFor(() => expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:flow-read-capture', {
      scopeRoot: '/w',
      dir: '/runs/one',
      stepId: 'login',
      iteration: undefined,
      attempt: 1
    }));
  });

  /** An earlier attempt has settled and been written, even though the step is still going. */
  it('reads an earlier attempt while a later one is in flight', async () => {
    window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
    renderPane({ iteration: undefined, node: { state: 'retrying', attempt: 2, assertions: [], outputs: {} } });

    await waitFor(() => expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
      'renderer:flow-read-capture',
      expect.objectContaining({ attempt: 1 })
    ));
  });

  /**
   * §9's attempts. The control is on the header rather than a tab because what it changes — the
   * request and the response — is on the tabs, and a chooser that lived on a tab of its own showed
   * nothing happening when you used it.
   */
  describe('the attempt selector (§9)', () => {
    const polled = { state: 'success', attempts: 3, assertions: [], outputs: {}, capturePath: '/runs/one/login' };

    const captureFor = (attempt) => ({
      response: {
        status: 200,
        headers: {},
        responseTimeMs: 12,
        body: { kind: 'text', contentType: 'application/json', text: `{"state":"${attempt < 3 ? 'pending' : 'ready'}"}` }
      }
    });

    it('sits between the step and its outcome, where the request and response it selects are read', () => {
      renderPane({ iteration: undefined, node: polled });

      const header = [...document.querySelector('.sheet-header').children];
      expect(header.map((element) => element.className)).toEqual([
        'detail-step',
        'detail-attempt',
        `detail-status ${polled.state}`
      ]);
    });

    it('offers every attempt the step made, opening on the one that settled it', () => {
      renderPane({ iteration: undefined, node: polled });

      const options = [...screen.getByTestId('flow-step-attempt').options].map((option) => option.text);
      expect(options).toEqual(['Attempt 1', 'Attempt 2', 'Attempt 3']);
      // The final attempt is the one `StepResult` was built from, so the pane opens on the step's
      // own verdict rather than on the first of two that did not settle it.
      expect(screen.getByTestId('flow-step-attempt')).toHaveValue('3');
    });

    /** 001 §14.5 captures each retry separately because that is the only way to see what changed. */
    it('re-reads the response from the attempt chosen', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve(captureFor(attempt))
      );
      renderPane({ iteration: undefined, node: polled });
      fireEvent.click(screen.getByTestId('flow-step-tab-response'));

      expect(await screen.findByTestId('body')).toHaveTextContent('ready');

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });

      await waitFor(() => expect(screen.getByTestId('body')).toHaveTextContent('pending'));
    });

    /** A running step follows its newest *settled* attempt, so a poll's responses arrive as it goes. */
    it('follows the attempts of a running step until one is chosen', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve(captureFor(attempt))
      );
      const { update } = renderPane({
        iteration: undefined,
        node: { state: 'retrying', attempt: 2, assertions: [], outputs: {} }
      });

      await waitFor(() => expect(screen.getByTestId('flow-step-attempt')).toHaveValue('1'));

      update({ node: { state: 'retrying', attempt: 3, assertions: [], outputs: {} } });

      expect(screen.getByTestId('flow-step-attempt')).toHaveValue('2');

      // Chosen, and it stops following.
      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });
      update({ node: { state: 'retrying', attempt: 4, assertions: [], outputs: {} } });

      expect(screen.getByTestId('flow-step-attempt')).toHaveValue('1');
    });

    /**
     * The defect: `StepResult` carries the outcome of the attempt that *settled* the step, so a poll
     * that failed twice and then passed showed a passing assertion against attempt 1's response.
     * 001 §14.5 records each attempt's own outcomes in its capture, which is what makes an attempt
     * readable as one call.
     */
    it('shows the assertions the chosen attempt was given, not the step\'s', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve({
          ...captureFor(attempt),
          assertions: [{ expr: 'res.body.state', expected: 'ready', actual: attempt < 3 ? 'pending' : 'ready', passed: attempt === 3 }]
        })
      );
      renderPane({
        iteration: undefined,
        // The step's own assertions — what the pane used to show for every attempt.
        node: { ...polled, assertions: [{ expr: 'res.body.state', expected: 'ready', actual: 'ready', passed: true }] }
      });
      fireEvent.click(screen.getByTestId('flow-step-tab-assertions'));

      await waitFor(() => expect(document.querySelector('.detail-table tbody tr')).toHaveClass('passed'));

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });

      expect(await screen.findByText('"pending"')).toBeInTheDocument();
      expect(document.querySelector('.detail-table tbody tr')).toHaveClass('failed');
    });

    /** Validation is per-attempt for the same reason, and travels in the same file. */
    it('shows the validation the chosen attempt was given', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve({
          ...captureFor(attempt),
          validation: attempt === 3 ? undefined : { response: { valid: false, errors: [{ path: '/state', message: 'not ready' }] } }
        })
      );
      renderPane({ iteration: undefined, node: polled });
      fireEvent.click(screen.getByTestId('flow-step-tab-validation'));

      expect(await screen.findByText('No schema validation ran')).toBeInTheDocument();

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '2' } });

      expect(await screen.findByText('not ready')).toBeInTheDocument();
    });

    /**
     * Status, total duration and outputs describe the step — `run.ts` builds them from the attempt
     * that settled it and measures the duration across all of them. On an earlier attempt they are a
     * different call's, and the step's verdict is on its node in the graph regardless.
     */
    it('withholds the step-level outcome while an earlier attempt is being read', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve(captureFor(attempt))
      );
      renderPane({
        iteration: undefined,
        node: { ...polled, durationMs: 4200, outputs: { orderId: 'ord_1' } }
      });
      fireEvent.click(screen.getByTestId('flow-step-tab-response'));

      expect(await screen.findByText('success')).toBeInTheDocument();
      expect(screen.getByText('4200ms')).toBeInTheDocument();
      expect(screen.getByText('orderId')).toBeInTheDocument();

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });

      await waitFor(() => expect(screen.queryByText('success')).not.toBeInTheDocument());
      expect(screen.queryByText('4200ms')).not.toBeInTheDocument();
      expect(screen.queryByText('orderId')).not.toBeInTheDocument();
    });

    /** No captures, no attempt-level record — so there is nothing to choose between. */
    it('is absent when the run has no captures, where every outcome is the step\'s', () => {
      renderPane({ iteration: undefined, runDir: undefined, node: { ...polled, durationMs: 4200 } });

      expect(screen.queryByTestId('flow-step-attempt')).not.toBeInTheDocument();
      expect(screen.getByText('success')).toBeInTheDocument();
      expect(screen.getByText('4200ms')).toBeInTheDocument();
    });

    /** The one still in flight is offered too, and says what it is rather than failing a read. */
    it('offers the attempt a polling step is on, and reports it as unfinished', () => {
      renderPane({ iteration: undefined, node: { state: 'retrying', attempt: 2, assertions: [], outputs: {} } });

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '2' } });

      expect(screen.getByText('Attempt 2 has not finished')).toBeInTheDocument();
    });

    /** §10 swaps a past run under a step that stays selected; its attempt 1 is not this run's. */
    it('drops the chosen attempt when another run is opened', async () => {
      window.ipcRenderer.invoke.mockImplementation((channel, { attempt }) =>
        Promise.resolve(captureFor(attempt))
      );
      const { update } = renderPane({ iteration: undefined, node: polled });
      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });

      await waitFor(() =>
        expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
          'renderer:flow-read-capture',
          expect.objectContaining({ attempt: 1 })
        )
      );

      update({
        runDir: '/runs/two',
        node: { state: 'success', attempts: 2, assertions: [], outputs: {}, capturePath: '/runs/two/login' }
      });

      // The new run's own final attempt, not the number chosen against the run before it.
      expect(screen.getByTestId('flow-step-attempt')).toHaveValue('2');
      await waitFor(() =>
        expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
          'renderer:flow-read-capture',
          expect.objectContaining({ dir: '/runs/two', attempt: 2 })
        )
      );
    });
  });

  /**
   * §8.2's in-flight states, in the header. A running step shows no status and no duration here —
   * neither is its own until it settles — so without this its header reads like a finished step's.
   */
  describe('the in-flight spinner (§9)', () => {
    it('turns beside the attempt being read while the step is running', () => {
      window.ipcRenderer.invoke.mockResolvedValue({});
      renderPane({ iteration: undefined, node: { state: 'running', attempt: 1, assertions: [], outputs: {} } });

      expect(screen.getByTestId('flow-step-in-flight')).toBeInTheDocument();
    });

    /** A retry is the same request still in flight; a spinner that stopped would say it had landed. */
    it('stays up across the retries of a poll', () => {
      window.ipcRenderer.invoke.mockResolvedValue({});
      const { update } = renderPane({
        iteration: undefined,
        node: { state: 'running', attempt: 1, assertions: [], outputs: {} }
      });

      update({ node: { state: 'retrying', attempt: 4, assertions: [], outputs: {} } });

      expect(screen.getByTestId('flow-step-in-flight')).toBeInTheDocument();
    });

    /**
     * A node's state is the last thing the engine said, so a step that announced `step:start` and
     * never announced its end reads `running` for as long as the tab is open. Beside a run that has
     * ended, a spinner is the pane claiming a request is in flight that stopped minutes ago.
     */
    it('stops when the run ends without the step reporting, and says so instead', () => {
      window.ipcRenderer.invoke.mockResolvedValue({});
      renderPane({
        iteration: undefined,
        running: false,
        node: { state: 'running', attempt: 1, assertions: [], outputs: {} }
      });

      expect(screen.queryByTestId('flow-step-in-flight')).not.toBeInTheDocument();
      expect(screen.getByTestId('flow-step-unreported')).toBeInTheDocument();
      expect(screen.queryByText('running')).not.toBeInTheDocument();
    });

    it('stops when the step settles', () => {
      window.ipcRenderer.invoke.mockResolvedValue({});
      const { update } = renderPane({
        iteration: undefined,
        node: { state: 'retrying', attempt: 4, assertions: [], outputs: {} }
      });

      update({ node: { state: 'success', attempts: 4, durationMs: 900, assertions: [], outputs: {} } });

      expect(screen.queryByTestId('flow-step-in-flight')).not.toBeInTheDocument();
    });
  });

  /**
   * 001 §14.6's message. The reason names the rule; without the message a skipped step says
   * `unresolved-dependency` and never says which reference — and it has no capture that could.
   */
  describe('the reason and its message (§9)', () => {
    const skipped = {
      state: 'skipped',
      reason: 'unresolved-dependency',
      message: 'never produced: steps.login.token',
      attempts: 0,
      assertions: [],
      outputs: {}
    };

    it('shows the message beside the outcome it explains', () => {
      renderPane({ iteration: undefined, node: skipped });

      expect(screen.getByText(/skipped · unresolved-dependency/)).toBeInTheDocument();
      expect(screen.getByTestId('flow-step-message')).toHaveTextContent('never produced: steps.login.token');
    });

    /**
     * A schema failure's message ends with every error on one comma-separated line, which for a
     * response that missed several fields is the least readable form at the moment it matters most.
     */
    describe('a schema failure', () => {
      const errors = [
        { path: '/data/id', message: 'must be string' },
        { path: '/data/state', message: 'must be equal to one of the allowed values' }
      ];
      const invalid = {
        ...skipped,
        state: 'failed',
        reason: 'schema-validation-failed',
        message: `response does not match the 201 schema: ${errors.map((e) => `${e.path} ${e.message}`).join(', ')}`,
        validation: { response: { valid: false, errors } }
      };

      it('lists the errors as bullets, leaving the sentence that introduces them', () => {
        renderPane({ iteration: undefined, node: invalid });

        expect(screen.getByTestId('flow-step-message')).toHaveTextContent('response does not match the 201 schema:');
        const items = [...screen.getByTestId('flow-step-message-list').querySelectorAll('li')];
        expect(items.map((item) => item.textContent)).toEqual([
          '/data/id must be string',
          '/data/state must be equal to one of the allowed values'
        ]);
      });

      /** One error is a sentence, not a list — a bulleted list of one is a list for its own sake. */
      it('leaves a single error in the sentence', () => {
        const one = errors.slice(0, 1);
        renderPane({
          iteration: undefined,
          node: {
            ...invalid,
            message: `response does not match the 201 schema: ${one[0].path} ${one[0].message}`,
            validation: { response: { valid: false, errors: one } }
          }
        });

        expect(screen.queryByTestId('flow-step-message-list')).not.toBeInTheDocument();
        expect(screen.getByTestId('flow-step-message')).toHaveTextContent('/data/id must be string');
      });

      /**
       * The join is reconstructed and checked, so wording the engine changed shows whole rather than
       * being silently truncated to a lead with nothing under it.
       */
      it('shows the whole message when it does not end with the list it rebuilt', () => {
        renderPane({
          iteration: undefined,
          node: { ...invalid, message: 'response does not match the 201 schema: something else entirely' }
        });

        expect(screen.queryByTestId('flow-step-message-list')).not.toBeInTheDocument();
        expect(screen.getByTestId('flow-step-message')).toHaveTextContent('something else entirely');
      });

      /**
       * A response that missed forty fields produces forty bullets, which pushes §9's tabs off the
       * pane — the outcome is at the top and the request that caused it is below the fold, with no
       * way to scroll past.
       */
      describe('when there are more errors than fit', () => {
        const many = Array.from({ length: 12 }, (unused, index) => ({
          path: `/data/field${index}`,
          message: 'must be string'
        }));
        const crowded = {
          ...invalid,
          message: `response does not match the 201 schema: ${many.map((e) => `${e.path} ${e.message}`).join(', ')}`,
          validation: { response: { valid: false, errors: many } }
        };

        const shown = () => [...screen.getByTestId('flow-step-message-list').querySelectorAll('li')];

        it('shows the first few and says how many are behind them', () => {
          renderPane({ iteration: undefined, node: crowded });

          expect(shown()).toHaveLength(3);
          expect(screen.getByTestId('flow-step-message-toggle')).toHaveTextContent('Show 9 more');
        });

        it('shows the rest when asked, and goes back', () => {
          renderPane({ iteration: undefined, node: crowded });

          fireEvent.click(screen.getByTestId('flow-step-message-toggle'));

          expect(shown()).toHaveLength(12);
          expect(screen.getByTestId('flow-step-message-toggle')).toHaveTextContent('Show less');

          fireEvent.click(screen.getByTestId('flow-step-message-toggle'));
          expect(shown()).toHaveLength(3);
        });

        /** Expanded it scrolls in a box of its own rather than growing without bound. */
        it('bounds itself once expanded', () => {
          renderPane({ iteration: undefined, node: crowded });

          expect(screen.getByTestId('flow-step-message-list')).not.toHaveClass('is-expanded');
          fireEvent.click(screen.getByTestId('flow-step-message-toggle'));
          expect(screen.getByTestId('flow-step-message-list')).toHaveClass('is-expanded');
        });

        /** The lead names the failure and is what the collapsed form is for. */
        it('keeps the sentence visible either way', () => {
          renderPane({ iteration: undefined, node: crowded });

          expect(screen.getByTestId('flow-step-message')).toHaveTextContent('response does not match the 201 schema:');
        });
      });

      /** A list short enough to read whole has nothing to collapse. */
      it('offers no toggle when every error already fits', () => {
        renderPane({ iteration: undefined, node: invalid });

        expect(screen.queryByTestId('flow-step-message-toggle')).not.toBeInTheDocument();
      });

      /** Every other reason is one sentence and must not grow a list. */
      it('leaves a non-schema message alone', () => {
        renderPane({ iteration: undefined, node: skipped });

        expect(screen.queryByTestId('flow-step-message-list')).not.toBeInTheDocument();
      });
    });

    /** The step's verdict, so it belongs with the attempt that settled the step and no other. */
    it('withholds it on an earlier attempt', () => {
      window.ipcRenderer.invoke.mockResolvedValue({});
      renderPane({
        iteration: undefined,
        node: {
          state: 'failed',
          reason: 'unexpected-status',
          message: 'got 503',
          attempts: 3,
          assertions: [],
          outputs: {},
          capturePath: '/runs/one/login'
        }
      });

      expect(screen.getByTestId('flow-step-message')).toBeInTheDocument();

      fireEvent.change(screen.getByTestId('flow-step-attempt'), { target: { value: '1' } });

      expect(screen.queryByTestId('flow-step-message')).not.toBeInTheDocument();
    });

    it('renders nothing where the engine had nothing to add', () => {
      renderPane({ iteration: undefined });

      expect(screen.queryByTestId('flow-step-message')).not.toBeInTheDocument();
    });
  });

  /**
   * 001 §14.5 lets an artifact write fail without failing the run, so a step can have dispatched,
   * been judged, and have nothing on disk. Reading anyway rendered that as "the capture could not be
   * read" — this pane blamed for a file that was never written, with the reason sitting unmentioned
   * on the run's own diagnostics.
   */
  it('says a capture was never written rather than that it could not be read', () => {
    renderPane({
      iteration: undefined,
      // §13.2 reports `capturePath` on a step that has one; this step made two attempts and has none.
      node: { state: 'failed', reason: 'assertion-failed', attempts: 2, assertions: [], outputs: {} }
    });

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(screen.getByText(/capture was not written/)).toBeInTheDocument();
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
  });

  /** 001 §11.2's skips never dispatch, so there is no capture and never will be one. */
  it('says a step that dispatched nothing sent nothing, rather than failing a read', () => {
    renderPane({
      iteration: undefined,
      node: { state: 'skipped', reason: 'condition-false', attempts: 0, assertions: [], outputs: {} }
    });
    openRequest();

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(screen.getByText('Nothing was sent')).toBeInTheDocument();
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
  });

  /**
   * 001 §12: a `uses:` step dispatches nothing of its own — its requests are the sub-flow's steps,
   * reported under namespaced ids. It has no capture by construction, and the pane used to render
   * that as a write that failed, sending the reader to run diagnostics that say nothing about it.
   */
  describe('a uses: step', () => {
    const container = {
      state: 'failed',
      reason: 'subflow-failed',
      kind: 'subflow',
      message: 'pay/charge',
      attempts: 1,
      assertions: [],
      outputs: {}
    };

    it('says it sent nothing itself rather than blaming a capture nobody wrote', () => {
      renderPane({ iteration: undefined, node: container });

      expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
      expect(screen.getByText(/sends nothing itself/)).toBeInTheDocument();
      expect(screen.queryByText(/capture was not written/)).not.toBeInTheDocument();
    });

    /** Its internals are still running, and there is no attempt of its own to wait for. */
    it('says the same while the sub-flow is still running', () => {
      renderPane({ iteration: undefined, node: { ...container, state: 'running', status: undefined } });

      expect(screen.getByText(/sends nothing itself/)).toBeInTheDocument();
      expect(screen.queryByText('Attempt 1 has not finished')).not.toBeInTheDocument();
    });

    it('says the same for a run that captured nothing', () => {
      renderPane({ iteration: undefined, runDir: undefined, node: container });

      expect(screen.getByText(/sends nothing itself/)).toBeInTheDocument();
      expect(screen.queryByText('Captures were disabled for this run')).not.toBeInTheDocument();
    });

    /** §5.4: the steps that line names are not on the drawing until the container is expanded. */
    it('offers to draw the steps it names, and stops once they are drawn', () => {
      const onExpandSubflow = jest.fn();
      const { update } = renderPane({ iteration: undefined, node: container, onExpandSubflow });

      fireEvent.click(screen.getByTestId('flow-step-expand-subflow'));
      expect(onExpandSubflow).toHaveBeenCalled();

      update({ onExpandSubflow: undefined });
      expect(screen.queryByTestId('flow-step-expand-subflow')).not.toBeInTheDocument();
      expect(screen.getByText(/sends nothing itself/)).toBeInTheDocument();
    });

    /** What the container does have of its own: 001 §12's `exports:`, read out of the sub-flow. */
    it('shows the sub-flow exports on the response tab', () => {
      renderPane({ iteration: undefined, node: { ...container, outputs: { token: 'abc' } } });

      fireEvent.click(screen.getByTestId('flow-step-tab-response'));

      expect(screen.getByText('token')).toBeInTheDocument();
    });
  });

  it('says the read failed rather than claiming nothing was sent', async () => {
    window.ipcRenderer.invoke.mockRejectedValue(new Error('no capture for login attempt 1'));
    renderPane({ iteration: undefined });

    expect(await screen.findByText(/could not be read/)).toBeInTheDocument();
    expect(screen.queryByText('Nothing was sent')).not.toBeInTheDocument();
  });

  it('pretty-prints a JSON body and shows it last', async () => {
    window.ipcRenderer.invoke.mockResolvedValue({
      request: {
        method: 'POST',
        url: 'https://x/pay',
        headers: { 'content-type': 'application/json' },
        // 002 §11.2's CapturedBody is a tagged union — the text kind carries `text`, and a captured
        // body is whatever went over the wire, which for JSON is usually one line.
        body: { kind: 'text', contentType: 'application/json', text: '{"amount":100,"currency":"GBP"}' }
      }
    });
    renderPane({ iteration: undefined });
    openRequest();

    const body = await screen.findByTestId('body');
    expect(body).toHaveTextContent('"amount": 100');
    expect(body.textContent).toContain('\n');
    // §9 puts the payload last, after the headers and the declared outputs.
    const rendered = [...document.querySelectorAll('.detail-row, [data-testid="body"]')];
    expect(rendered[rendered.length - 1]).toBe(body);
  });

  /**
   * The inspector is a column sized for a form, and a body is the widest thing a step has. The wide
   * view shows the request and the response of the attempt the inspector is reading, side by side.
   */
  describe('the wide body view', () => {
    const exchange = {
      request: {
        method: 'POST',
        url: 'https://x/pay',
        body: { kind: 'text', contentType: 'application/json', text: '{"amount":100}' }
      },
      response: {
        status: 200,
        statusText: 'OK',
        responseTimeMs: 12,
        body: { kind: 'text', contentType: 'application/json', text: '{"id":"pay_1"}' }
      },
      assertions: [
        { expr: 'status eq 200', passed: true, actual: 200, expected: 200 },
        { expr: '$.id eq pay_2', passed: false, actual: 'pay_1', expected: 'pay_2' }
      ]
    };

    const openWideView = async () => {
      window.ipcRenderer.invoke.mockResolvedValue(exchange);
      renderPane({ iteration: undefined });
      fireEvent.click(await screen.findByTestId('flow-step-body-expand-response'));
    };

    it('opens on both bodies, each named by its call', async () => {
      await openWideView();

      expect(screen.getByTestId('flow-body-view-pane-request')).toHaveTextContent('POST https://x/pay');
      expect(screen.getByTestId('flow-body-view-pane-request')).toHaveTextContent('"amount": 100');
      expect(screen.getByTestId('flow-body-view-pane-response')).toHaveTextContent('200 OK');
      expect(screen.getByTestId('flow-body-view-pane-response')).toHaveTextContent('"id": "pay_1"');
    });

    /** §9: for a reader who reached the pane by the keyboard. */
    it('opens on W pressed in the pane, and not while a key is text', async () => {
      window.ipcRenderer.invoke.mockResolvedValue(exchange);
      renderPane({ iteration: undefined });
      await screen.findByTestId('flow-step-body-expand-response');
      const pane = screen.getByTestId('flow-step-detail');

      fireEvent.keyDown(pane, { key: 'w', metaKey: true });
      expect(screen.queryByTestId('flow-body-view')).not.toBeInTheDocument();

      fireEvent.keyDown(pane, { key: 'w' });
      expect(screen.getByTestId('flow-body-view')).toBeInTheDocument();
    });

    /** §9: the search is the editor's own, reached by the key the editor binds it to. */
    it('opens the body editor’s search from the pane’s Find control', async () => {
      await openWideView();
      const openSearch = jest.fn();
      const editor = { focus: jest.fn(), getOption: () => ({ 'Cmd-F': openSearch }) };
      const drawn = document.createElement('div');
      drawn.className = 'CodeMirror';
      drawn.CodeMirror = editor;
      screen.getByTestId('flow-body-view-pane-response').appendChild(drawn);

      fireEvent.click(screen.getByTestId('flow-body-view-find-response'));

      expect(editor.focus).toHaveBeenCalled();
      expect(openSearch).toHaveBeenCalledWith(editor);
    });

    /** §9: a body read by its structure. */
    it('shows what a JSONPath selects from a body in that body’s place, and the body again when the filter closes', async () => {
      await openWideView();

      fireEvent.click(screen.getByTestId('flow-body-view-filter-response'));
      fireEvent.change(screen.getByTestId('flow-body-view-filter-input-response'), { target: { value: '$.id' } });

      expect(screen.getByTestId('flow-body-view-filter-result-response')).toHaveTextContent('1 match');
      expect(screen.getByTestId('flow-body-view-pane-response')).toHaveTextContent('"pay_1"');
      expect(screen.getByTestId('flow-body-view-pane-response')).not.toHaveTextContent('"id"');

      fireEvent.keyDown(screen.getByTestId('flow-body-view-filter-input-response'), { key: 'Escape' });

      expect(screen.getByTestId('flow-body-view')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-body-view-filter-input-response')).not.toBeInTheDocument();
      expect(screen.getByTestId('flow-body-view-pane-response')).toHaveTextContent('"id": "pay_1"');
    });

    it('sets the request body against the response body, line by line', async () => {
      await openWideView();

      fireEvent.click(screen.getByTestId('flow-body-view-show-diff'));

      const lines = [...screen.getByTestId('flow-body-view-diff').querySelectorAll('.body-diff-line')];
      expect(lines.map((line) => `${line.dataset.side}:${line.textContent}`)).toEqual([
        'both:{',
        'request:−  "amount": 100',
        'response:+  "id": "pay_1"',
        'both:}'
      ]);
      expect(screen.queryByTestId('flow-body-view-pane-request')).not.toBeInTheDocument();
    });

    it('shows one body when one is chosen', async () => {
      await openWideView();
      fireEvent.click(screen.getByTestId('flow-body-view-show-request'));

      expect(screen.getByTestId('flow-body-view-pane-request')).toBeInTheDocument();
      expect(screen.queryByTestId('flow-body-view-pane-response')).not.toBeInTheDocument();
    });

    it('names the assertion that failed beside the bodies', async () => {
      await openWideView();

      const verdict = screen.getByTestId('flow-body-view-assertions');
      expect(verdict).toHaveTextContent('1 of 2 passed');
      expect(verdict).toHaveTextContent('$.id eq pay_2');
      expect(verdict).not.toHaveTextContent('status eq 200');
    });

    it('closes on Escape without passing the key on', async () => {
      const onKeyDown = jest.fn();
      document.addEventListener('keydown', onKeyDown);
      await openWideView();

      fireEvent.keyDown(screen.getByTestId('flow-body-view-close'), { key: 'Escape' });
      document.removeEventListener('keydown', onKeyDown);

      expect(screen.queryByTestId('flow-body-view')).not.toBeInTheDocument();
      expect(onKeyDown).not.toHaveBeenCalled();
    });

    it('copies the body as it is drawn', async () => {
      const writeText = jest.fn().mockResolvedValue();
      Object.assign(navigator, { clipboard: { writeText } });
      await openWideView();

      fireEvent.click(screen.getByTestId('flow-body-view-copy-request'));

      expect(writeText).toHaveBeenCalledWith(JSON.stringify({ amount: 100 }, null, 2));
    });
  });

  /**
   * §9's bodies opened at a fixed height, which is wrong for exactly the captures worth opening: a
   * large response read through a box sized for a small one, inside a pane that also scrolls.
   */
  describe('a body viewport sized to its content', () => {
    const withBody = { body: { kind: 'text', contentType: 'application/json', text: '{"a":1}' } };

    /** jsdom lays nothing out, so the sizer's height is stubbed to stand in for a rendered editor. */
    const sizerHeight = (px) => {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => px });
    };

    afterEach(() => {
      delete HTMLElement.prototype.offsetHeight;
    });

    it('takes its height from the body it holds', async () => {
      sizerHeight(742);
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', ...withBody } });
      renderPane({ iteration: undefined });
      openRequest();

      expect(await screen.findByTestId('flow-step-body-request')).toHaveStyle({ height: '750px' });
    });

    /**
     * CodeMirror virtualizes against its own height, so a box as tall as a 50,000-line response puts
     * every one of those lines in the DOM — and 001 §14.5 caps the size of a capture nowhere.
     */
    it('stops growing at the cap, leaving the editor to scroll inside it', async () => {
      sizerHeight(90000);
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', ...withBody } });
      renderPane({ iteration: undefined });
      openRequest();

      expect(await screen.findByTestId('flow-step-body-request')).toHaveStyle({ height: '4000px' });
    });

    it('keeps a floor, so an empty body is not a hairline', async () => {
      sizerHeight(2);
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', ...withBody } });
      renderPane({ iteration: undefined });
      openRequest();

      expect(await screen.findByTestId('flow-step-body-request')).toHaveStyle({ height: '96px' });
    });
  });

  describe('headers (§9)', () => {
    it('shows what the host reported sending, which a step declaring none still has', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        request: {
          method: 'POST',
          url: 'https://x',
          // The capture records the sent set (001 §13.2's `requestHeaders`); a step that declared no
          // headers of its own still sent these, and the pane showed an empty gap for them.
          headers: { 'content-type': 'application/json', 'Authorization': '••••' }
        }
      });
      renderPane({ iteration: undefined });
      openRequest();

      expect(await screen.findByText('Headers')).toBeInTheDocument();
      expect(screen.getByText('content-type')).toBeInTheDocument();
      expect(screen.getByText('Authorization')).toBeInTheDocument();
    });

    it('says so when a capture recorded none, rather than showing a gap', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
      renderPane({ iteration: undefined });
      openRequest();

      expect(await screen.findByText('None recorded')).toBeInTheDocument();
    });

    /** §13.2 types a response header `string | string[]`, and Set-Cookie genuinely repeats. */
    it('joins a repeated response header rather than rendering an array', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        response: {
          status: 200,
          responseTimeMs: 3,
          headers: { 'set-cookie': ['a=1', 'b=2'] }
        }
      });
      renderPane({ iteration: undefined });
      fireEvent.click(screen.getByTestId('flow-step-tab-response'));

      expect(await screen.findByText('a=1, b=2')).toBeInTheDocument();
    });
  });

  describe('declared outputs (§9)', () => {
    const withOutputs = {
      state: 'success',
      attempts: 1,
      assertions: [],
      outputs: { paymentId: 'pay_1' },
      capturePath: '/runs/one/login'
    };

    const openResponse = () => fireEvent.click(screen.getByTestId('flow-step-tab-response'));

    it('sits directly above the response body, not above the tabs', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        response: {
          status: 200,
          headers: { 'content-type': 'application/json' },
          responseTimeMs: 12,
          body: { kind: 'text', contentType: 'application/json', text: '{"id":"pay_1"}' }
        }
      });
      renderPane({ iteration: undefined, node: withOutputs });
      openResponse();

      const body = await screen.findByTestId('body');
      const rendered = [...document.querySelectorAll('.detail-outputs, [data-testid="body"]')];
      expect(rendered).toHaveLength(2);
      // Above the body it was read out of, and nothing between them.
      expect(rendered[0]).toHaveClass('detail-outputs');
      expect(rendered[1]).toBe(body);
    });

    /** It was on all of them, including three that have nothing to do with a value read off a response. */
    it.each(['request', 'assertions', 'validation'])('stays off the %s tab', (name) => {
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
      renderPane({ iteration: undefined, node: withOutputs });

      fireEvent.click(screen.getByTestId(`flow-step-tab-${name}`));

      expect(document.querySelector('.detail-outputs')).toBeNull();
    });

    /** Outputs arrive in `StepResult`, so a run with no capture still has them to show. */
    it('renders with captures disabled, where there is no body at all', () => {
      renderPane({ iteration: undefined, node: withOutputs, runDir: undefined });
      openResponse();

      expect(screen.getByText('paymentId')).toBeInTheDocument();
      expect(screen.getByText('Captures were disabled for this run')).toBeInTheDocument();
    });
  });

  it('names a binary body rather than trying to show it', async () => {
    window.ipcRenderer.invoke.mockResolvedValue({
      response: {
        status: 200,
        headers: {},
        responseTimeMs: 12,
        body: { kind: 'binary', contentType: 'application/pdf', byteLength: 2048, file: 'attempt-1.response.pdf' }
      }
    });
    renderPane({ iteration: undefined });
    fireEvent.click(screen.getByTestId('flow-step-tab-response'));

    // 001 §14.5 never inlines a binary body; it names the sibling artifact it wrote instead.
    expect(await screen.findByText(/attempt-1\.response\.pdf/)).toBeInTheDocument();
  });

  describe('which runs have captures (§9)', () => {
    /** 001 §13.2 omits `captureDir` at `run:start` when capture was off; its absence is the answer. */
    it('says so when the run reported no capture directory at all', async () => {
      renderPane({ runDir: undefined, iteration: undefined });

      expect(await screen.findByText('Captures were disabled for this run')).toBeInTheDocument();
      expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    });

    /**
     * The defect: the pane read the run control's checkbox, so unchecking it to configure the *next*
     * run blanked the captures of the run on screen — and a stored run written by `bru` last week
     * inherited whatever the control happened to say now.
     */
    /**
     * The defect: the pane read the run control's checkbox, so unchecking it to configure the *next*
     * run blanked the captures of the run on screen — and a stored run written by `bru` last week
     * inherited whatever the control happened to say now. `captureEnabled` is passed here precisely
     * because it must be inert: on the old code this render showed "Captures were disabled".
     */
    it('shows a finished run captures whatever the next run is configured to do', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({ request: { method: 'GET', url: 'https://x', headers: {} } });
      renderPane({ iteration: undefined, captureEnabled: false });
      openRequest();

      expect(await screen.findByText('URL')).toBeInTheDocument();
      expect(screen.queryByText('Captures were disabled for this run')).not.toBeInTheDocument();
    });
  });
});

/**
 * §8.1 extracts a value or it does not, and an output that found nothing is simply absent from the
 * result — so a pane listing what was extracted shows a path that missed as no row at all. That is
 * the failure this pane is most often opened to diagnose.
 */
describe('B4.17 — the outputs it lists', () => {
  const settled = (outputs) => ({ state: 'success', attempts: 1, assertions: [], outputs, capturePath: '/runs/one/login' });

  it('lists an output that resolved to nothing, as undefined', () => {
    renderPane({
      iteration: undefined,
      node: settled({ token: 'tok-1' }),
      declaredOutputs: ['token', 'role']
    });

    expect(screen.getByTestId('flow-step-output-undefined-role')).toHaveTextContent('undefined');
    expect(screen.queryByTestId('flow-step-output-undefined-token')).not.toBeInTheDocument();
  });

  /** A run recorded before the flow was edited still shows everything it produced. */
  it('lists a value it holds under a name the description does not carry', () => {
    renderPane({ iteration: undefined, node: settled({ legacy: 'kept' }), declaredOutputs: ['token'] });

    expect(screen.getByTestId('flow-step-output-undefined-token')).toBeInTheDocument();
    expect(screen.getByText('"kept"')).toBeInTheDocument();
  });

  it('shows nothing where the step declares none and produced none', () => {
    renderPane({ iteration: undefined, node: settled({}), declaredOutputs: [] });

    expect(screen.queryByText('Outputs')).not.toBeInTheDocument();
  });
});

/**
 * §10.2 writes an assertion as `<expr> <op> <value>`: the expression's value on the left, what it
 * was compared against on the right. The two columns beside the line read in that order, and say
 * which is which — the order is only checkable by eye on a row that failed, and by then the reader
 * is already trying to work out why.
 */
describe('the assertions it lists', () => {
  const asserted = (assertions) => ({ state: 'failed', attempts: 1, assertions, outputs: {} });
  // No `runDir`, so the pane shows the step's own outcome rather than reading an attempt's capture —
  // which attempt these came from is a different scenario, above.
  const renderAssertions = (assertions) => {
    renderPane({ iteration: undefined, runDir: undefined, node: asserted(assertions) });
    fireEvent.click(screen.getByTestId('flow-step-tab-assertions'));
  };

  it('names the columns, and puts the actual value before the expected one', () => {
    renderAssertions([{ expr: 'res.status eq 201', expected: 201, actual: 500, passed: false }]);

    const headings = [...document.querySelectorAll('.detail-table th')].map((cell) => cell.textContent);
    expect(headings).toEqual(['', 'Assertion', 'Actual', 'Expected']);

    const cells = [...document.querySelectorAll('.detail-table tbody td')].map((cell) => cell.textContent);
    expect(cells).toEqual(['✗', 'res.status eq 201', '500', '201']);
  });

  /** An operator that takes no operand has nothing to compare against, and the cell stays empty. */
  it('leaves the expected column empty for a unary assertion', () => {
    renderAssertions([{ expr: 'res.body.items isEmpty', actual: [], passed: false }]);

    const cells = [...document.querySelectorAll('.detail-table tbody td')].map((cell) => cell.textContent);
    expect(cells).toEqual(['✗', 'res.body.items isEmpty', '[]', '']);
  });
});

/** U2.4f, 002 §8.4 — a step the run's end selected opens on the tab that says why it failed. */
describe('the tab that explains a failure', () => {
  it('is Assertions when an assertion failed', () => {
    expect(explainingTab({ assertions: [{ passed: true }, { passed: false }] })).toBe('assertions');
  });

  it('is Validation when either side broke its schema', () => {
    expect(explainingTab({ assertions: [{ passed: true }], validation: { response: { valid: false, errors: [] } } })).toBe('validation');
    expect(explainingTab({ validation: { request: { valid: false, errors: [] }, response: { valid: true, errors: [] } } })).toBe('validation');
  });

  /** A transport error or a timeout is said by the banner above the tabs. */
  it('names no tab for a failure neither of them explains', () => {
    expect(explainingTab({ assertions: [{ passed: true }], validation: { response: { valid: true, errors: [] } } })).toBeUndefined();
    expect(explainingTab({ assertions: [] })).toBeUndefined();
    expect(explainingTab(undefined)).toBeUndefined();
  });

  it('is the tab the pane opens on when it is given', () => {
    renderPane({
      iteration: undefined,
      runDir: undefined,
      initialTab: 'assertions',
      node: { state: 'failed', attempts: 1, assertions: [{ expr: 'res.status eq 201', expected: 201, actual: 500, passed: false }], outputs: {} }
    });

    expect(screen.getByText('res.status eq 201')).toBeInTheDocument();
  });
});

/**
 * L13.3 — the iterations of a loop are chosen on the step's header, as its attempts are (006 §9).
 *
 * One selection governs every tab, because the engine writes each iteration's attempts to a
 * directory of their own, and the pane reads the capture of the iteration and the attempt it shows.
 */
describe('L13.3 — StepDetail and the iterations of a loop', () => {
  const looped = {
    state: 'success',
    attempts: 4,
    kind: 'operation',
    assertions: [],
    outputs: {},
    capturePath: '/runs/one/call_each',
    loop: { count: 3, of: 3, matched: true, index: 2, value: 'c', attemptsPerIteration: [1, 2, 1] }
  };

  const captureFor = ({ loopIteration, attempt }) => ({
    response: {
      status: 200,
      headers: {},
      responseTimeMs: 1,
      body: { kind: 'text', contentType: 'text/plain', text: `iteration ${loopIteration} attempt ${attempt}` }
    }
  });

  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn((channel, request) => Promise.resolve(captureFor(request))) };
  });

  it('offers every iteration, beside the attempts, and opens on the one that decided the step', () => {
    renderPane({ stepId: 'call_each', iteration: undefined, node: looped });

    const options = [...screen.getByTestId('flow-step-iteration').options].map((option) => option.text);
    expect(options).toEqual(['Iteration 1', 'Iteration 2', 'Iteration 3']);
    // `loop.index` 2 is the third iteration, and the title says which number a flow would call it.
    expect(screen.getByTestId('flow-step-iteration')).toHaveValue('2');
    expect(screen.getByTestId('flow-step-iteration')).toHaveAttribute('title', 'loop.index 2');
    const header = [...document.querySelector('.sheet-header').children].map((element) => element.className);
    expect(header.slice(0, 3)).toEqual(['detail-step', 'detail-iteration', 'detail-attempt']);
  });

  it('asks for the capture of the iteration and the attempt that it shows', async () => {
    renderPane({ stepId: 'call_each', iteration: undefined, node: looped });

    await waitFor(() => expect(window.ipcRenderer.invoke).toHaveBeenCalled());
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:flow-read-capture', {
      scopeRoot: '/w',
      dir: '/runs/one',
      stepId: 'call_each',
      iteration: undefined,
      loopIteration: 2,
      attempt: 1
    });
  });

  it('re-reads the response from the iteration chosen, on that iteration\'s final attempt', async () => {
    renderPane({ stepId: 'call_each', iteration: undefined, node: looped });
    expect(await screen.findByTestId('body')).toHaveTextContent('iteration 2 attempt 1');

    fireEvent.change(screen.getByTestId('flow-step-iteration'), { target: { value: '1' } });

    // Iteration 1 retried once, so it has two attempts, and the pane opens on the second.
    await waitFor(() => expect(screen.getByTestId('body')).toHaveTextContent('iteration 1 attempt 2'));
    const attempts = [...screen.getByTestId('flow-step-attempt').options].map((option) => option.text);
    expect(attempts).toEqual(['Attempt 1', 'Attempt 2']);
  });

  it('gives each iteration its own attempts, where none retried', () => {
    renderPane({
      stepId: 'call_each',
      iteration: undefined,
      node: { ...looped, attempts: 3, loop: { count: 3, matched: true } }
    });

    expect([...screen.getByTestId('flow-step-attempt').options].map((option) => option.text)).toEqual(['Attempt 1']);
  });

  /** Only the deciding iteration's final attempt is the call that the step's own outcome was built from. */
  it('shows the status of the step on the deciding iteration only', () => {
    renderPane({ stepId: 'call_each', iteration: undefined, node: looped });
    expect(document.querySelector('.detail-status')).toHaveTextContent('success');

    fireEvent.change(screen.getByTestId('flow-step-iteration'), { target: { value: '0' } });

    expect(document.querySelector('.detail-status')).toBeNull();
  });

  it('opens a failed loop on the iteration that failed', () => {
    renderPane({
      stepId: 'call_each',
      iteration: undefined,
      node: { ...looped, state: 'failed', reason: 'unexpected-status', loop: { count: 2, of: 3, matched: false, index: 1, value: 'b' } }
    });

    expect(screen.getByTestId('flow-step-iteration')).toHaveValue('1');
  });

  it('follows the iterations of a running loop until one is chosen', async () => {
    const running = (iteration, attempts) => ({
      state: 'running',
      kind: 'operation',
      assertions: [],
      outputs: {},
      iteration,
      iterationOf: 5,
      iterationAttempts: attempts
    });
    const { update } = renderPane({ stepId: 'call_each', iteration: undefined, node: running(2, { 0: 1, 1: 1, 2: 1 }) });

    // Iteration 2 is in flight with its first attempt, so the newest capture is iteration 1's.
    await waitFor(() => expect(screen.getByTestId('flow-step-iteration')).toHaveValue('1'));
    expect([...screen.getByTestId('flow-step-iteration').options]).toHaveLength(3);

    update({ node: running(3, { 0: 1, 1: 1, 2: 1, 3: 1 }) });
    expect(screen.getByTestId('flow-step-iteration')).toHaveValue('2');

    // Chosen, and it stops following.
    fireEvent.change(screen.getByTestId('flow-step-iteration'), { target: { value: '0' } });
    update({ node: running(4, { 0: 1, 1: 1, 2: 1, 3: 1, 4: 1 }) });
    expect(screen.getByTestId('flow-step-iteration')).toHaveValue('0');
  });

  it('follows the earlier attempt of the iteration that is retrying', async () => {
    renderPane({
      stepId: 'call_each',
      iteration: undefined,
      node: { state: 'retrying', kind: 'operation', assertions: [], outputs: {}, iteration: 1, iterationAttempts: { 0: 1, 1: 2 } }
    });

    await waitFor(() => expect(screen.getByTestId('flow-step-iteration')).toHaveValue('1'));
    expect(screen.getByTestId('flow-step-attempt')).toHaveValue('1');
  });

  it('says which iteration has not finished, rather than reading a capture that cannot exist yet', () => {
    renderPane({
      stepId: 'call_each',
      iteration: undefined,
      node: { state: 'running', kind: 'operation', assertions: [], outputs: {}, iteration: 0, iterationAttempts: { 0: 1 } }
    });

    expect(window.ipcRenderer.invoke).not.toHaveBeenCalled();
    expect(screen.getByText('Iteration 1, attempt 1 has not finished')).toBeInTheDocument();
  });

  it('offers no iteration for a step with no loop, nor for a sub-flow that is looped', () => {
    renderPane({ iteration: undefined });
    expect(screen.queryByTestId('flow-step-iteration')).toBeNull();

    renderPane({ stepId: 'auth', iteration: undefined, node: { ...looped, kind: 'subflow' } });
    expect(screen.queryAllByTestId('flow-step-iteration')).toHaveLength(0);
  });

  it('offers no iteration for a loop that ran none', () => {
    renderPane({
      stepId: 'call_each',
      iteration: undefined,
      node: { state: 'success', attempts: 0, kind: 'operation', assertions: [], outputs: {}, loop: { count: 0, of: 0, matched: false } }
    });

    expect(screen.queryByTestId('flow-step-iteration')).toBeNull();
  });
});
