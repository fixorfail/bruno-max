import * as fs from 'fs';
import * as path from 'path';
import { test, expect, Page } from '../../playwright';
import { buildCommonLocators, openFlow, openFlowsSection } from '../../pages';

/**
 * 001 §12.6 — a flow that `meta.skip:` parks, as the sidebar shows it and the flow settings pane writes it.
 *
 * The app is launched per test with `restartApp`, so it watches this test's own copy of the
 * workspace, and the disk is read back with `fs`.
 */

/** The outcomes the newest suite under `.bruno-runs/` recorded, by flow id; empty until one finishes. */
const newestSuiteOutcomes = (workspaceRoot: string): Record<string, string> => {
  const captureRoot = path.join(workspaceRoot, '.bruno-runs');
  if (!fs.existsSync(captureRoot)) return {};
  const [newest] = fs.readdirSync(captureRoot).filter((entry) => entry.startsWith('suite-')).sort().reverse();
  const manifest = newest ? path.join(captureRoot, newest, 'suite.json') : '';
  if (!manifest || !fs.existsSync(manifest)) return {};
  const { flows = [] } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  return Object.fromEntries(flows.map((entry: { id: string; outcome: string }) => [entry.id, entry.outcome]));
};

const launch = async (restartApp: (options?: object) => Promise<{ firstWindow: () => Promise<Page> }>) => {
  const app = await restartApp({});
  const page = await app.firstWindow();
  await page.locator('[data-app-state="loaded"]').waitFor({ timeout: 30000 });
  await openFlowsSection(page);
  return page;
};

test.describe('001 §12.6 — a skipped flow', () => {
  test.describe.configure({ timeout: 90_000 });

  test('the sidebar marks a skipped flow, with its reason on hover', async ({ restartApp, workspaceFixturePath }) => {
    await test.step('Park a flow with a reason', async () => {
      fs.writeFileSync(
        path.join(workspaceFixturePath!, 'flows', 'parked.flow.yml'),
        'version: 1\nmeta:\n  name: Parked\n  skip:\n    reason: Vendor sandbox down\nsteps: []\n'
      );
    });

    const page = await launch(restartApp);
    const { flows } = buildCommonLocators(page);

    await test.step('The row carries the badge, and the other rows do not', async () => {
      await expect(flows.section.skipBadge('parked.flow.yml')).toBeVisible({ timeout: 60000 });
      await expect(flows.section.skipBadge('parked.flow.yml')).toHaveAttribute('title', 'Vendor sandbox down');
      await expect(flows.section.skipBadge('linear.flow.yml')).toHaveCount(0);
    });
  });

  test('the flow settings pane writes the skip, and removes it', async ({ restartApp, workspaceFixturePath }) => {
    const page = await launch(restartApp);
    const { flows } = buildCommonLocators(page);
    const file = path.join(workspaceFixturePath!, 'flows', 'linear.flow.yml');
    await openFlow(page, 'linear.flow.yml');

    await test.step('Check Skip on the runs tab, give a reason, and save', async () => {
      await flows.designer.settings().waitFor({ state: 'visible' });
      await flows.designer.settingsTab('runs').click();
      await flows.designer.skip().check();
      await flows.designer.skipReason().fill('Vendor sandbox down');
      await flows.designer.skipReason().press('Enter');
      await flows.designer.save().click();
    });

    await test.step('The file carries the skip, and the row shows it', async () => {
      await expect(flows.section.skipBadge('linear.flow.yml')).toHaveAttribute('title', 'Vendor sandbox down');
      expect(fs.readFileSync(file, 'utf8')).toContain('  skip:\n    reason: Vendor sandbox down\n');
    });

    await test.step('Uncheck Skip and save', async () => {
      await expect(flows.designer.skipReason()).toHaveValue('Vendor sandbox down');
      await flows.designer.skip().uncheck();
      await flows.designer.save().click();
    });

    await test.step('The skip is gone from the file and from the row', async () => {
      await expect(flows.section.skipBadge('linear.flow.yml')).toHaveCount(0);
      expect(fs.readFileSync(file, 'utf8')).not.toContain('skip:');
    });
  });

  test('a suite run saves the open draft first, so it honors a skip set in the pane', async ({ restartApp, workspaceFixturePath }) => {
    const page = await launch(restartApp);
    const { flows } = buildCommonLocators(page);
    const file = path.join(workspaceFixturePath!, 'flows', 'linear.flow.yml');
    await openFlow(page, 'linear.flow.yml');

    await test.step('Set the skip in the pane, and do not save', async () => {
      await flows.designer.settingsTab('runs').click();
      await flows.designer.skip().check();
      await flows.designer.skipReason().fill('Vendor sandbox down');
      await flows.designer.skipReason().press('Enter');
      await expect(flows.designer.save()).toBeEnabled();
      expect(fs.readFileSync(file, 'utf8')).not.toContain('skip:');
    });

    await test.step('Run the listed flows from the sidebar', async () => {
      await flows.section.search().fill('flows/linear');
      await flows.section.run().click();
    });

    await test.step('The draft is on disk before the suite reads it, and the suite skips the flow', async () => {
      await expect(flows.designer.save()).toBeDisabled();
      expect(fs.readFileSync(file, 'utf8')).toContain('  skip:\n    reason: Vendor sandbox down\n');
      await expect(flows.section.skipBadge('linear.flow.yml')).toHaveAttribute('title', 'Vendor sandbox down');
      await expect.poll(() => newestSuiteOutcomes(workspaceFixturePath!)['flows/linear'], { timeout: 30000 }).toBe('skipped');
    });
  });

  test('the properties dialog has no skip control', async ({ restartApp }) => {
    const page = await launch(restartApp);
    const { flows } = buildCommonLocators(page);
    await flows.section.row('linear.flow.yml').waitFor({ state: 'visible', timeout: 60000 });

    await flows.section.row('linear.flow.yml').hover();
    await flows.section.menuTrigger('linear.flow.yml').click();
    await flows.section.properties('linear.flow.yml').click();
    await page.getByTestId('flow-properties-name').waitFor({ state: 'visible' });

    await expect(page.getByTestId('flow-properties-skip')).toHaveCount(0);
  });
});
