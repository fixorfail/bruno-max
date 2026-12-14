import { basenameOf, runDirIn, scopeRootOfCapture, suiteDirOfRun } from './runLocation';

describe('where a capture directory is contained (002 §10)', () => {
  it('is rooted at whatever holds its .bruno-runs', () => {
    expect(scopeRootOfCapture('/work/shop/.bruno-runs/20260101-a1b2')).toBe('/work/shop');
    expect(scopeRootOfCapture('/work/shop/.bruno-runs/20260101-a1b2/checkout-1')).toBe('/work/shop');
    expect(scopeRootOfCapture('/downloads/artifact/.bruno-runs')).toBe('/downloads/artifact');
  });

  it('reads a Windows path the same way', () => {
    expect(scopeRootOfCapture('C:\\work\\shop\\.bruno-runs\\20260101-a1b2')).toBe('C:\\work\\shop');
  });

  it('has no root for a path in no .bruno-runs, or one that only resembles it', () => {
    expect(scopeRootOfCapture('/work/shop/runs/a')).toBeUndefined();
    expect(scopeRootOfCapture('/work/shop/.bruno-runs-old/a')).toBeUndefined();
    expect(scopeRootOfCapture(undefined)).toBeUndefined();
  });

  it('names a run directory from its suite, and a suite from its run', () => {
    expect(runDirIn('/w/.bruno-runs/s1', 'checkout-1')).toBe('/w/.bruno-runs/s1/checkout-1');
    expect(runDirIn('C:\\w\\.bruno-runs\\s1', 'checkout-1')).toBe('C:\\w\\.bruno-runs\\s1\\checkout-1');
    expect(suiteDirOfRun('/w/.bruno-runs/s1/checkout-1')).toBe('/w/.bruno-runs/s1');
    expect(basenameOf('/w/.bruno-runs/s1/')).toBe('s1');
  });
});
