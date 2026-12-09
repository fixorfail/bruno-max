import themes from 'themes/index';
import { flowTokens } from './index';

describe('flowTokens', () => {
  it('defines the same tokens for the light set and the dark set', () => {
    expect(Object.keys(flowTokens('light')).sort()).toEqual(Object.keys(flowTokens('dark')).sort());
  });

  it('selects the dark set for a mode that is not light', () => {
    expect(flowTokens(undefined)).toBe(flowTokens('dark'));
  });

  it('gives every app theme a mode that selects a set', () => {
    for (const theme of Object.values(themes)) {
      expect(['light', 'dark']).toContain(theme.mode);
    }
  });
});
