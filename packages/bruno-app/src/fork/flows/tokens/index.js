import { css } from 'styled-components';

/**
 * The flows design tokens: one set for light themes and one set for dark themes.
 *
 * The flows screens do not read the app theme's colours. The app ships many themes, and a surface
 * that derives its look from each of them cannot hold one contrast-checked design. Each app theme
 * selects a set by its `mode`, so every dark theme draws the same flows screens.
 *
 * Green, amber and red mean a run outcome and nothing else (002 §8.2). The accent is violet for that
 * reason: it marks selection and controls, and it cannot be read as an outcome. The `code-*` tokens
 * keep to the same rule — a string in a response body is not a passed step — so syntax is drawn in
 * the blues and violets around the accent.
 */
const TOKENS = {
  dark: {
    'canvas': '#0a0b0e',
    'panel': '#111318',
    'raised': '#171a21',
    'sunken': '#13151b',
    'glass': 'rgba(23, 26, 33, 0.86)',
    'line': 'rgba(255, 255, 255, 0.07)',
    'line-strong': 'rgba(255, 255, 255, 0.12)',
    'edge': '#4a5062',
    'dot': 'rgba(255, 255, 255, 0.075)',
    'text': '#eceef3',
    'text-2': '#a7adbb',
    'text-3': '#838a9b',
    'accent': '#9a9bff',
    'accent-solid': '#6d6ef5',
    'accent-wash': 'rgba(154, 155, 255, 0.14)',
    'on-accent': '#ffffff',
    'ok': '#3dd68c',
    'ok-wash': 'rgba(61, 214, 140, 0.13)',
    'warn': '#f5b84a',
    'warn-wash': 'rgba(245, 184, 74, 0.14)',
    'caution': '#fb923c',
    'danger': '#ff7a7a',
    'danger-wash': 'rgba(255, 122, 122, 0.13)',
    'info': '#62b8ff',
    'shadow': 'inset 0 1px 0 rgba(255, 255, 255, 0.05), 0 12px 32px -12px rgba(0, 0, 0, 0.7)',
    'node-shadow': 'drop-shadow(0 10px 14px rgba(0, 0, 0, 0.45))',
    'scrim': 'rgba(4, 5, 8, 0.6)',
    'code-property': '#a9b8ff',
    'code-string': '#7fd1e0',
    'code-number': '#c9a5ff',
    'code-keyword': '#9a9bff',
    'code-definition': '#8fc1ff'
  },
  light: {
    'canvas': '#f3f4f7',
    'panel': '#ffffff',
    'raised': '#ffffff',
    'sunken': '#f7f8fa',
    'glass': 'rgba(255, 255, 255, 0.9)',
    'line': 'rgba(16, 20, 32, 0.08)',
    'line-strong': 'rgba(16, 20, 32, 0.14)',
    'edge': '#a9afbd',
    'dot': 'rgba(16, 20, 32, 0.11)',
    'text': '#13151b',
    'text-2': '#474e5e',
    'text-3': '#626a7b',
    'accent': '#4b43e0',
    'accent-solid': '#4b43e0',
    'accent-wash': 'rgba(75, 67, 224, 0.09)',
    'on-accent': '#ffffff',
    'ok': '#0b7f4c',
    'ok-wash': 'rgba(11, 127, 76, 0.1)',
    'warn': '#96590a',
    'warn-wash': 'rgba(190, 120, 10, 0.13)',
    'caution': '#b4500b',
    'danger': '#c5302f',
    'danger-wash': 'rgba(197, 48, 47, 0.09)',
    'info': '#1b66c9',
    'shadow': '0 1px 2px rgba(16, 20, 32, 0.05), 0 14px 32px -16px rgba(16, 20, 32, 0.22)',
    'node-shadow': 'drop-shadow(0 6px 10px rgba(16, 20, 32, 0.12))',
    'scrim': 'rgba(16, 20, 32, 0.28)',
    'code-property': '#3b3fb8',
    'code-string': '#0f6e86',
    'code-number': '#7a3fc0',
    'code-keyword': '#4b43e0',
    'code-definition': '#1b66c9'
  }
};

/** The token set for a theme mode. A mode that is not `light` selects the dark set. */
export const flowTokens = (mode) => TOKENS[mode === 'light' ? 'light' : 'dark'];

/**
 * A code editor inside a flows surface, in the flows colours.
 *
 * The editor is upstream's `CodeEditor`, which colours itself from the app theme and offers no hook
 * to change that. Its rules are `!important` under one class, so these are written under the
 * surface's class three times over to outrank them from the outside; upstream's stylesheet is
 * untouched. Variable highlighting and lint marks are left as the editor draws them.
 */
const flowCode = css`
  &&& div.CodeMirror {
    color: var(--flow-text);
    background: var(--flow-sunken);
  }

  &&& .editor-shell {
    border-color: var(--flow-line-strong);
    border-radius: 9px;
  }

  &&& .CodeMirror-gutters {
    background: var(--flow-sunken);
    border-right: 1px solid var(--flow-line);
  }

  &&& .CodeMirror-linenumber,
  &&& .CodeMirror-foldgutter {
    color: var(--flow-text-3);
  }

  &&& .CodeMirror-cursor {
    border-left-color: var(--flow-text);
  }

  &&& .CodeMirror-selected,
  &&& .CodeMirror-focused .CodeMirror-selected {
    background: var(--flow-accent-wash);
  }

  &&& .CodeMirror-activeline-background {
    background: var(--flow-accent-wash);
  }

  &&& .cm-s-default,
  &&& .cm-s-monokai {
    span.cm-property {
      color: var(--flow-code-property) !important;
    }
    span.cm-string {
      color: var(--flow-code-string) !important;
    }
    span.cm-number,
    span.cm-atom {
      color: var(--flow-code-number) !important;
    }
    span.cm-keyword {
      color: var(--flow-code-keyword) !important;
    }
    span.cm-def,
    span.cm-tag {
      color: var(--flow-code-definition) !important;
    }
    span.cm-variable,
    span.cm-variable-2 {
      color: var(--flow-text) !important;
    }
    span.cm-comment {
      color: var(--flow-text-3) !important;
    }
    span.cm-operator,
    span.cm-tag.cm-bracket {
      color: var(--flow-text-2) !important;
    }
  }
`;

/**
 * The tokens as `--flow-*` custom properties, for the root of a flows surface.
 *
 * Every flows stylesheet reads `var(--flow-…)`, so a surface that renders outside the flow tab — a
 * dialog in a portal — must include this fragment on its own root. It carries the code editor's
 * colours with it, so an editor is in the flows palette wherever the tokens are.
 */
export const flowVars = css`
  ${(props) =>
    Object.entries(flowTokens(props.theme.mode))
      .map(([name, value]) => `--flow-${name}: ${value};`)
      .join('\n')}
  --flow-ease: cubic-bezier(0.32, 0.72, 0, 1);
  --flow-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  ${flowCode}
`;

/**
 * The control styles the flows surfaces share. A flows stylesheet includes this fragment once, and
 * its markup uses the class names, so a button looks the same in the header, the inspector and a
 * dialog.
 */
export const flowControls = css`
  .flow-eyebrow {
    font-size: 0.625rem;
    font-weight: 500;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--flow-text-3);
  }

  .flow-field {
    padding: 0.375rem 0.625rem;
    font-size: 0.75rem;
    color: var(--flow-text);
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 9px;
    transition: border-color 0.3s var(--flow-ease), box-shadow 0.3s var(--flow-ease);

    &:focus,
    &:focus-within {
      outline: none;
      border-color: var(--flow-accent);
      box-shadow: 0 0 0 3px var(--flow-accent-wash);
    }
  }

  .flow-icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 9px;
    color: var(--flow-text-2);
    transition: background-color 0.3s var(--flow-ease), color 0.3s var(--flow-ease);

    &:hover,
    &:focus-visible {
      outline: none;
      color: var(--flow-text);
      background: var(--flow-accent-wash);
    }
  }

  .flow-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.5rem;
    font-size: 0.6875rem;
    color: var(--flow-text-2);
    border: 1px solid var(--flow-line-strong);
    border-radius: 999px;
    white-space: nowrap;
  }
`;
