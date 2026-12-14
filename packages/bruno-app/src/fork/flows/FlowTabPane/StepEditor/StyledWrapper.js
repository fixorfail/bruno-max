import styled from 'styled-components';
import Inspector from '../Inspector';

/**
 * The sheet's chrome is `Inspector`'s; what is styled here is the form drawn into it.
 *
 * The controls take the same tokens the collections' request pane gives its own — `theme.input`
 * for a box, `theme.colors.accent` for a tick, `theme.codemirror` through the editor it embeds —
 * so a step reads as a request being written. Bruno's `textbox` class carries no rule of its own:
 * every pane that uses it (the modal, the preferences) styles it in its own wrapper, and one that
 * does not gets the browser's white box whatever the theme.
 */
const StyledWrapper = styled(Inspector)`
  /* An arrow typed as the two characters = and > is drawn as one glyph by a font with calt
     ligatures — Fira Code, JetBrains Mono. In a code editor that is the author's own choice of code
     font; in a form control it reads as the app having rewritten what was typed, and an output's
     script form is written into a table cell. The value underneath is the two characters either
     way; this only stops the box from claiming otherwise. The app disables them the same way for
     its diff rows.

     CodeMirror draws its text in divs rather than in the textarea it takes input through, so the
     editors on these tabs keep whatever their code font does. */
  input,
  textarea,
  select {
    font-variant-ligatures: none;
    font-feature-settings: 'liga' 0, 'calt' 0;
  }

  .editor-step {
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .editor-operation {
    font-family: var(--flow-mono);
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-text-2);
  }

  .editor-refusal {
    margin-left: auto;
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-danger);
  }

  .editor-dangled {
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-caution);
  }

  /* The label column takes the width of the longest label on the tab and no more — "Id" sits by
     its box rather than a column's width from it — and wraps only past the width the Settings
     tab's sentences would otherwise claim. */
  .editor-fields {
    display: grid;
    grid-template-columns: fit-content(9rem) minmax(0, 1fr);
    gap: 0.5rem 0.75rem;
    align-items: center;
    max-width: 44rem;
  }

  .editor-label {
    font-size: ${(props) => props.theme.font.size.sm};
    font-weight: 500;
    color: var(--flow-text-2);
  }

  .editor-field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    min-width: 0;

    .textbox {
      flex: 1;
      min-width: 0;
    }

    /* A select is read whole or not at all, so it keeps room for its longest choice and the hint
       beside it moves to the next line when the two do not fit. */
    select.textbox {
      min-width: 8.5rem;
    }
  }

  .editor-hint {
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-text-2);
  }

  .editor-value {
    font-family: var(--flow-mono);
    font-size: ${(props) => props.theme.font.size.base};
  }

  .textbox {
    width: 100%;
    line-height: 1.5;
    padding: 0.25rem 0.5rem;
    font-size: ${(props) => props.theme.font.size.base};
    color: var(--flow-text);
    background-color: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 9px;
    outline: none;
    transition: border-color 0.3s var(--flow-ease), box-shadow 0.3s var(--flow-ease);

    &:focus {
      border-color: var(--flow-accent);
      box-shadow: 0 0 0 3px var(--flow-accent-wash);
      outline: none;
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  /* The native chevron is the platform's and ignores the theme; this one is the modal's. The list
     it opens is painted by the platform too, so its rows are given the page's own colours. */
  select.textbox {
    appearance: none;
    padding-right: 1.75rem;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23999' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
    background-repeat: no-repeat;
    background-position: right 0.5rem center;
    cursor: pointer;

    option {
      background-color: var(--flow-panel);
      color: var(--flow-text);
    }
  }

  /* A select in a row of prose — a dependency's step, the join — sizes to its words. */
  .editor-depends-row select.textbox,
  .editor-check select.textbox {
    width: auto;
  }

  input[type='checkbox'] {
    width: 14px;
    height: 14px;
    margin: 0;
    cursor: pointer;
    accent-color: var(--flow-accent);
  }

  .editor-section {
    margin-bottom: 1rem;
  }

  /* The table's own scroll box. It has a floor because the table virtualises its rows against
     this box and the box would otherwise take its height from the rows — a box the height of the
     header alone gives the virtualiser no room to render a row into, and neither ever grows. Tall
     enough that a table of a few rows never scrolls inside it, and bounded so a long one scrolls
     here rather than growing the sheet. */
  .editor-table {
    min-height: 6.75rem;
    max-height: 16rem;
    overflow-y: auto;
  }

  /* §8.2 against §10.2, beside the field it is about: muted, because it is an annotation on the form
     rather than part of it, and it carries its sentence in a title the pointer and a reader both get. */
  .editor-code-marker {
    display: inline-flex;
    align-items: center;
    margin-left: 0.375rem;
    color: var(--flow-text-2);
    cursor: help;
    vertical-align: middle;
  }

  /* An output's script is named by the output it produces — the only thing tying the editor under
     the table to its row. */
  .editor-script-name-label {
    font-family: var(--flow-mono);
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-text-2);
  }

  .editor-section-title {
    font-size: 0.625rem;
    font-weight: 500;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--flow-text-3);
    margin-bottom: 0.5rem;
  }

  /* The flow's block, not the step's — set apart from the step's own scripts beneath it as a sunken
     panel, the way the legend sits apart from the drawing. */
  .editor-shared-scripts {
    padding: 0.625rem 0.875rem;
    background: var(--flow-sunken);
    border: 1px solid var(--flow-line-strong);
    border-radius: 12px;
  }

  .editor-shared-script-add {
    width: auto;
    margin-top: 0.25rem;
    font-size: ${(props) => props.theme.font.size.sm};
    padding-top: 0.125rem;
    padding-bottom: 0.125rem;
  }

  .editor-shared-script {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.125rem 0;

    code {
      font-size: ${(props) => props.theme.font.size.sm};
    }
  }

  .editor-script-entry {
    margin-bottom: 0.5rem;
  }

  .editor-script-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.25rem;
  }

  .editor-script-name {
    width: 16rem;
    font-family: var(--flow-mono);
  }

  /* Three lines of script, boxed: the editor's own border is the page's colour in the dark
     theme, and an unframed editor between two framed names reads as a gap. */
  .editor-body.editor-script-body {
    height: 5rem;
    margin-bottom: 0;
    border: 1px solid var(--flow-line-strong);
    border-radius: 9px;
    overflow: hidden;
  }

  /* A box the editor fills and scrolls inside. The height here is what the box is *before* anything
     has been drawn into it — §6.7 sizes it to the document from there, inline, so this is the
     fallback for the first paint and for a host with no ResizeObserver. The border is the editor's
     own. */
  .editor-body {
    height: 12rem;
    margin-bottom: 0.75rem;

    .CodeMirror {
      height: 100%;
    }
  }

  .editor-output-default {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-top: 0.5rem;
  }

  /* A row that publishes a default says so without being focused. */
  select[data-has-default] {
    font-style: italic;
  }

  .editor-warning {
    margin-top: 0.375rem;
    padding: 0.25rem 0.5rem;
    border-radius: 0.375rem;
    background: var(--flow-warn-wash);
    color: var(--flow-warn);
    font-size: 0.75rem;
  }

  .editor-error {
    margin: -0.5rem 0 0.75rem;
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-danger);
  }

  .editor-check {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: ${(props) => props.theme.font.size.base};
  }

  .editor-depends-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: 0.25rem 0;
  }

  .editor-depends-reasons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    flex-basis: 100%;
    gap: 0.375rem 0.75rem;
    padding-left: 0.75rem;
    border-left: 1px solid var(--flow-line);
  }

  .editor-depends-actions {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin-top: 0.375rem;
  }

  .editor-script {
    font-family: var(--flow-mono);
    resize: vertical;
  }

  .editor-export-row {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
    font-size: ${(props) => props.theme.font.size.base};
    padding: 0.125rem 0;

    code {
      font-size: ${(props) => props.theme.font.size.sm};
    }
  }

  .editor-opaque {
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--flow-line);
  }

  .editor-opaque-title {
    font-size: ${(props) => props.theme.font.size.sm};
    color: var(--flow-text-3);
    margin-bottom: 0.25rem;
  }

  .editor-opaque-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: ${(props) => props.theme.font.size.base};
    padding: 0.125rem 0;

    code {
      font-size: ${(props) => props.theme.font.size.sm};
    }
  }

  .editor-tag {
    font-size: ${(props) => props.theme.font.size.xs};
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0 0.375rem;
    color: var(--flow-text-2);
  }
`;

export default StyledWrapper;
