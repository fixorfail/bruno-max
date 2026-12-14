import { diffLines } from 'diff';
import { JSONPath } from 'jsonpath-plus';

/**
 * 002 §9 — the two tools the wide view has for reading a body by its structure: a JSONPath filter
 * over one body, and a line comparison of one body against the other.
 */

const parse = (text) => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return { ok: false };
  }
};

/** Whether a body's text is JSON, which is what a filter can be asked of. */
export const isJson = (text) => typeof text === 'string' && text.trim() !== '' && parse(text).ok;

/**
 * What a JSONPath selects from a body: every match, as the list JSONPath answers with, so one match
 * and several read the same way. `error` instead when the path cannot be read.
 */
export const filterJson = (text, path) => {
  const json = parse(text);
  if (!json.ok) {
    return { error: 'The body is not JSON' };
  }
  try {
    const matches = JSONPath({ path, json: json.value });
    return { text: JSON.stringify(matches, null, 2), count: matches.length };
  } catch (error) {
    return { error: 'Not a JSONPath' };
  }
};

const sortKeys = (value) => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
  }
  return value;
};

/**
 * A JSON body is compared with its keys in one order and one indentation: the order a server wrote
 * its keys in is not a difference between what was sent and what came back.
 */
const comparable = (text) => {
  const json = parse(text);
  const shown = json.ok ? JSON.stringify(sortKeys(json.value), null, 2) : text;
  return shown.endsWith('\n') ? shown : `${shown}\n`;
};

/** One row per line: in the request only, in the response only, or in both. */
export const diffBodies = (request, response) =>
  diffLines(comparable(request), comparable(response)).flatMap((part) => {
    const side = part.removed ? 'request' : part.added ? 'response' : 'both';
    return part.value.replace(/\n$/, '').split('\n').map((text) => ({ side, text }));
  });
