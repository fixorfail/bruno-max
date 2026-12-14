import React, { useEffect, useMemo, useState } from 'react';
import path from 'path';
import classnames from 'classnames';
import { useDispatch, useSelector } from 'react-redux';
import {
  IconChevronRight,
  IconCursorText,
  IconDots,
  IconDotsVertical,
  IconCopy,
  IconEdit,
  IconFolder,
  IconListCheck,
  IconFolderPlus,
  IconFoldDown,
  IconFoldUp,
  IconPlayerPlay,
  IconPlayerStop,
  IconPlus,
  IconRefresh,
  IconStack2,
  IconSearch,
  IconSettings,
  IconSitemap,
  IconX
} from '@tabler/icons';
import escapeRegExp from 'lodash/escapeRegExp';
import toast from 'react-hot-toast';
import SidebarSection from 'components/Sidebar/SidebarSection';
import { useSidebarAccordion } from 'components/Sidebar/SidebarAccordionContext';
import ActionIcon from 'ui/ActionIcon';
import MenuDropdown from 'ui/MenuDropdown';
import { addTab } from 'providers/ReduxStore/slices/tabs';
import { uuid } from 'utils/common';
import { normalizePath } from 'utils/common/path';
import { getRevealInFolderLabel } from 'utils/common/platform';
import { isForkTab } from 'fork/tabTypes';
import { usePersistedState } from 'hooks/usePersistedState';
import { collectionUidForScope } from '../collectionScope';
import {
  cancelSuiteRun,
  didNotPass,
  flowsFolderFor,
  listFlowSuites,
  moveFlowEntry,
  readFlowProperties,
  rerunFailedFlows,
  revealFlowPath,
  runFlowSelection
} from '../actions';
import { openRunFromDisk, openSuiteTab } from '../records';
import {
  ancestorFolderKeysOf,
  baseDirectoryOf,
  buildFlowTree,
  emptyFoldersOf,
  flowLabel,
  flowsDirectoryOf,
  folderBucketOf,
  folderKeysOf,
  relativePathOf
} from '../flowTree';
import { folderToggled, foldersCollapsed, foldersExpanded, libraryFolderCreated, runOutcomeSeen } from '../slice';
import CreateFlow from '../CreateFlow';
import CreateFlowFolder from '../CreateFlowFolder';
import FlowProperties from '../FlowProperties';
import RenameScript from '../RenameScript';
import { retargetFlowTabs } from '../retargetTabs';
import DraggableFlowRow from './DraggableFlowRow';
import IndentBlocks from './IndentBlocks';
import useFlowDrop from './useFlowDrop';
import StyledWrapper, { SuiteProgress } from './StyledWrapper';

/**
 * 002 §4.1 — one section, grouped by scope, rather than flows nested inside their collection.
 *
 * Nesting them in the collection tree would put fork logic inside upstream's most-churned recursive
 * renderer (`Sidebar/Collections/.../CollectionItem/`) and be re-merged forever, for an adjacency a
 * group header communicates nearly as well.
 */

/**
 * The flows of the workspace the sidebar is currently showing — the same narrowing upstream's own
 * collection list does, and for the same reason: the sidebar is about one workspace at a time.
 *
 * **`state.flows.flows` is the union of every scope ever watched**, which is wider than it looks.
 * Electron sends `main:workspace-opened` for the default workspace *and* every previously opened one
 * at startup (`ipc/workspace.js`'s `main:renderer-ready`), each is watched, and nothing unwatches a
 * scope when the active workspace changes — `unwatchScope` exists and has no caller. Without this
 * filter the section lists every workspace's flows at once and switching workspaces changes nothing.
 *
 * **A collection-scoped flow is matched by its collection, not by `workspaceRoot`.** No emitter of
 * `main:collection-opened` passes a `workspacePath`, so `ipcEvents` falls back to the collection's own
 * path as the scope's workspace root; matching on that would hide every collection flow there is.
 * `workspace.collections` is the list upstream's `Sidebar/Collections` filters on, so the two sections
 * agree on what belongs to the workspace by construction.
 *
 * §4.1d's folder entries carry the same two roots, and are narrowed by the same rule.
 */
const flowsInWorkspace = (flows, workspace) => {
  if (!workspace) {
    return [];
  }

  const collectionRoots = new Set(
    (workspace.collections || []).map((entry) => entry.path).filter(Boolean).map(normalizePath)
  );
  const workspaceRoot = normalizePath(workspace.pathname);

  return flows.filter((flow) =>
    flow.collectionRoot
      ? collectionRoots.has(normalizePath(flow.collectionRoot))
      : Boolean(workspaceRoot) && normalizePath(flow.workspaceRoot) === workspaceRoot
  );
};

/**
 * §4.1b: the typed text as a pattern — **an escaped literal**, always case-insensitive.
 *
 * The box is a search field, not a regex field: someone typing `payments (v2)` is naming a flow, and
 * an unescaped pattern would either fail to compile or quietly match `payments v2` instead. `--grep`
 * compiles the user's own expression because a command line is where a regular expression is worth
 * offering; both compile with `i`, because `flowSearchTerms` normalises no case and a tag typed in
 * the wrong one is an empty listing with nothing to explain it.
 */
const searchPattern = (text) => new RegExp(escapeRegExp(text), 'i');

/**
 * What an entry is matched on.
 *
 * A flow carries the engine's own `terms` (§11.3) — its id, `meta.name`, tags, `testId`, and each
 * step's name and `meta:` scalars — which is what makes this box and `bru flow run --grep` agree
 * about what a flow contains. **A flow therefore matches on text no row displays.** The row is not
 * annotated with which term found it: a term arrives as a bare string with no field name beside it,
 * so a listing that said "matched a tag" would be guessing at exactly the moments the reader was
 * relying on it.
 *
 * §4.5's scripts and §4.6's fixtures have no `meta:` to read and are reported with no terms, so they
 * match on their filename — which is what their row shows and what a `use:` or a `!file` names them
 * by.
 *
 * The **predicate** is spelled here rather than imported: `@bruno-max/flow`'s entry reaches the
 * runner and `@usebruno/js`'s Node sandbox, which is not a thing to pull into a browser bundle. The
 * half the two hosts must agree on is the *extraction*, and that stays in the engine and arrives on
 * the entry.
 */
const searchTermsOf = (entry) => entry.terms || [entry.filename];

const matchingFlows = (flows, filter) => {
  const text = filter.trim();
  if (!text) {
    return flows;
  }

  const pattern = searchPattern(text);
  return flows.filter((entry) => searchTermsOf(entry).some((term) => pattern.test(term)));
};

/**
 * §4.1b's search row — the section's own, directly below the header.
 *
 * Its markup is here rather than `components/SearchInput`'s, which hardcodes `autoFocus` and a fixed
 * DOM `id`: this row is rendered for as long as the section is open, so it would take the caret from
 * whatever the reader was typing every time the section came back. `Sidebar/Collections`'s own search
 * row is bespoke for the same reason, and this one is styled to read as its sibling.
 */
const FlowSearch = ({ value, onChange }) => (
  <div className="flow-search">
    <IconSearch size={14} strokeWidth={1.5} className="flow-search-icon" />
    <input
      type="text"
      name="flow-search"
      data-testid="flows-search"
      aria-label="Search flows"
      placeholder="Search flows..."
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck="false"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
    {value === '' ? null : (
      <div className="flow-search-clear" data-testid="flows-search-clear" onClick={() => onChange('')}>
        <IconX size={14} strokeWidth={1.5} />
      </div>
    )}
  </div>
);

/**
 * 002 §4.3's row menu — the way into raw YAML editing, §4.4's properties beside it, and §4.5's rename
 * on a script's own row.
 *
 * Upstream's sidebar-row menu, as the collection and API Spec rows build it: \`MenuDropdown\` on an
 * \`ActionIcon\` trigger, opened below the trigger and held in the sidebar's dropdown container, so
 * the trigger, the menu and its items look and behave as theirs do.
 *
 * **Each item's test id rides its label**, as the section header's menu does: \`MenuDropdown\` derives
 * an item's id from the menu's own and lowercases it, and a row's id carries a file name.
 *
 * Its clicks and keys are stopped here. The menu renders through a portal, so React still bubbles its
 * events to the row — whose click opens the flow and whose Enter opens or folds it, neither of which
 * is what choosing a menu item means.
 */
const RowMenu = ({ items }) => {
  const { dropdownContainerRef } = useSidebarAccordion();

  return (
    <div onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <MenuDropdown
        items={items.map((item) => ({
          id: item.testId,
          leftSection: item.icon,
          label: <span data-testid={item.testId}>{item.label}</span>,
          onClick: item.onClick
        }))}
        placement="bottom-start"
        appendTo={dropdownContainerRef?.current || document.body}
        popperOptions={{ strategy: 'fixed' }}
        data-testid="flow-row-menu"
      >
        <ActionIcon className="flow-menu-icon" data-testid="flow-menu-trigger">
          <IconDots size={18} />
        </ActionIcon>
      </MenuDropdown>
    </div>
  );
};

/**
 * Menu items are identified by the flow's bucket-relative path rather than its filename, for the
 * reason the row itself is (`relativePathOf`): two folders may hold a `create.flow.yml`, and a
 * duplicate `data-testid` fails in whichever test reaches for it second. A flow at the top of its
 * bucket has no folders, so the ids there are the filename ones that existed before folders did.
 */
/** §4.1d's reveal, on every row and folder — upstream's label, so it reads as the collection tree's does. */
const revealItem = (testId, onClick) => ({ testId, icon: IconFolder, label: getRevealInFolderLabel(), onClick });

const FlowMenu = ({ relativePath, onEditYaml, onEditProperties, onDuplicate, onReveal }) => (
  <RowMenu
    items={[
      { testId: `flow-edit-yaml-${relativePath}`, icon: IconEdit, label: 'Edit Yaml', onClick: onEditYaml },
      {
        testId: `flow-properties-${relativePath}`,
        icon: IconSettings,
        label: 'Flow Properties',
        onClick: onEditProperties
      },
      { testId: `flow-duplicate-${relativePath}`, icon: IconCopy, label: 'Duplicate', onClick: onDuplicate },
      revealItem(`flow-reveal-${relativePath}`, onReveal)
    ]}
  />
);

/**
 * §4.5's row menu: a rename, because a `.js` file has one thing about it to change — what it is
 * called — and §4.1d's reveal. §4.3's `Edit Yaml` and §4.4's properties both act on a flow's `meta:`,
 * which a script does not have, and opening the script is what the row itself already does.
 */
const ScriptMenu = ({ relativePath, onRename, onReveal }) => (
  <RowMenu
    items={[
      { testId: `script-rename-${relativePath}`, icon: IconCursorText, label: 'Rename', onClick: onRename },
      revealItem(`flow-reveal-${relativePath}`, onReveal)
    ]}
  />
);

/**
 * §4.1d: a folder's menu, and a group label's for the top of its `flows/` — a new folder inside it,
 * and the directory in the file manager. `testIdSuffix` is the folder's path within its bucket, or
 * the group's label.
 */
const FolderMenu = ({ testIdSuffix, onNewFolder, onReveal }) => (
  <RowMenu
    items={[
      { testId: `flow-new-folder-${testIdSuffix}`, icon: IconFolderPlus, label: 'New Folder', onClick: onNewFolder },
      revealItem(`flow-reveal-folder-${testIdSuffix}`, onReveal)
    ]}
  />
);

/**
 * §4.1: within a scope, library flows are listed last and under their own label.
 *
 * They are a different kind of thing to run: 001 §12.5 excludes them from a glob run, and running one
 * directly means supplying its `params:` first — so a list that interleaves them answers "what can I
 * run here" with a mix of flows and things that are really the parts other flows are built from.
 *
 * Only the libraries are labeled. The scope's header already names what the flows above are, and a
 * second header over them would be a heading per item type where one of the two types is the
 * exception — which is the same reason §5.1's markers mark what a step *has* rather than labeling
 * every step with what it is.
 */
const LIBRARY_LABEL = 'Libraries';

/**
 * §4.5: the `.js` helpers in `flows/scripts/`, listed last and under their own label.
 *
 * Below the libraries for the same reason those sit below the flows: the list answers "what can I
 * run here" from the top down, and a script is the furthest thing from an answer to it — 001 §8.6
 * makes it source composed into flows rather than anything that runs on its own. They are listed at
 * all because `use:` is explicit and a helper nobody can see is a helper nobody names.
 */
const SCRIPT_LABEL = 'Scripts';

/**
 * §4.6: the data files in `flows/fixtures/`, listed last and under their own label.
 *
 * Below the scripts because the list answers "what can I run here" from the top down and a fixture is
 * the furthest thing from an answer to it — 001 §7.4 makes one an input a flow reads, which does not
 * run and is not composed into anything that does. They are listed for the reason scripts are: a
 * `!file` path is explicit, and a corpus nobody can see is a corpus nobody reuses.
 */
const FIXTURE_LABEL = 'Fixtures';

const sectionsOf = ({ flows, libraries, scripts, fixtures, folders }, libraryFolders) =>
  [
    { key: 'flows', label: undefined, flows },
    { key: 'libraries', label: LIBRARY_LABEL, flows: libraries },
    { key: 'scripts', label: SCRIPT_LABEL, flows: scripts },
    { key: 'fixtures', label: FIXTURE_LABEL, flows: fixtures }
  ]
    // §4.1d: an empty folder is drawn in the bucket it sits in — among the libraries only when it was
    // made from their label this session, since the disk cannot say so.
    .map((section) => ({
      ...section,
      folders: folders.filter((folder) => folderBucketOf(folder, libraryFolders) === section.key)
    }))
    .filter((section) => section.flows.length || section.folders.length)
    // §4.1a: each bucket is a tree of its own, counted from its own base — so a helper in
    // `flows/scripts/auth/` reads by where it sits among the helpers rather than repeating the
    // `Scripts` label as a `scripts` folder row directly beneath it.
    .map((section) => ({
      key: section.key,
      label: section.label,
      tree: buildFlowTree(section.flows, section.key, section.folders)
    }));

/** Which of a group's four lists an entry belongs to — the watcher's flags, in precedence order. */
const bucketOf = (entry) => {
  /**
   * §8.5's connector file sits with the libraries, and is the only row there that is not a flow.
   *
   * It belongs to the same question they answer: these are the parts the scope's flows are built
   * from rather than things to run. A label of its own for a section that holds exactly one file —
   * and only in the scopes that have one — would be a heading per item, which §4.1 already declines
   * for the flows themselves.
   */
  if (entry.connectors) return 'libraries';
  if (entry.script) return 'scripts';
  if (entry.fixture) return 'fixtures';
  // The flag rides the watcher's tree entry (§11.3): the section lists flows nobody has opened, and
  // `describeFlow` — the only other source of it — resolves each flow's OpenAPI documents.
  return entry.library ? 'libraries' : 'flows';
};

/**
 * `folders` are §4.1d's folder entries, of which only the ones no file places are drawn from here. A
 * scope holding nothing but an empty folder still gets its group, so the folder just made is a row.
 */
const groupFlows = (flows, folders, libraryFolders) => {
  const groups = new Map();

  const groupOf = (entry) => {
    const root = entry.collectionRoot || entry.workspaceRoot;
    if (!groups.has(root)) {
      groups.set(root, {
        root,
        label: entry.collectionRoot ? path.basename(entry.collectionRoot) : 'Workspace',
        scope: { workspaceRoot: entry.workspaceRoot, collectionRoot: entry.collectionRoot },
        flows: [],
        libraries: [],
        scripts: [],
        fixtures: [],
        folders: []
      });
    }
    return groups.get(root);
  };

  for (const flow of flows) {
    groupOf(flow)[bucketOf(flow)].push(flow);
  }
  for (const folder of emptyFoldersOf(folders, flows)) {
    groupOf(folder).folders.push(folder);
  }

  // Workspace first, then collections by name — a stable order that does not depend on which
  // watcher reported first. Within a group, `buildFlowTree` orders each bucket.
  return [...groups.values()]
    .map((group) => ({ ...group, sections: sectionsOf(group, libraryFolders) }))
    .sort((a, b) => {
      if (a.label === 'Workspace') return -1;
      if (b.label === 'Workspace') return 1;
      return a.label.localeCompare(b.label);
    });
};

/**
 * 002 §10: the newest suite of all the scopes the section is showing, with the scope it belongs to.
 *
 * Compared as strings because `startedAt` is ISO-8601, which sorts chronologically that way — the
 * same reason `listSuites` orders on the field rather than on the directory name.
 */
const newestOf = (listed) =>
  listed.reduce(
    (newest, candidate) => (!newest || candidate.suite.startedAt > newest.suite.startedAt ? candidate : newest),
    null
  );

/** A bucket's flows in the order the section draws them — a level's folders, then its own rows. */
const flowsInListOrder = (node) => [...node.folders.flatMap(flowsInListOrder), ...node.flows];

/**
 * §4.1b: what the play button runs — every flow the filter is currently showing, and nothing else.
 *
 * **Libraries are not among them.** 001 §12.5 keeps them out of a glob run because running one means
 * supplying its `params:` first, which is a decision per invocation and not one a button over a list
 * can make; §4.1 already lists them apart for the same reason. Scripts and fixtures do not run at all.
 *
 * In listing order, because the suite's directory sits in the **first** flow's scope: the scope that
 * ends up owning the record is then the one at the top of the list the reader is looking at.
 */
const runnableFlowsOf = (groups) =>
  groups.flatMap((group) =>
    group.sections
      .filter((section) => section.key === 'flows')
      .flatMap((section) => flowsInListOrder(section.tree)));

/**
 * §4.1a: one folder of a bucket, and what is inside it when it is open.
 *
 * A closed folder renders none of its children, which is what upstream's collection tree does and is
 * more than cosmetic: the rows below carry the run marks and hover menus of flows the reader has
 * chosen not to look at.
 */
const FlowFolder = ({ folder, depth, isExpanded, onToggle, renderRow, folderActions }) => {
  const expanded = isExpanded(folder.key);
  const [isKeyboardFocused, setIsKeyboardFocused] = useState(false);
  const { isDropTarget, drop } = useFlowDrop({ directoryFor: () => folder.directory, onMove: folderActions.onMove });

  const toggle = () => onToggle(folder.key);

  return (
    <>
      <div
        ref={drop}
        className={classnames('flow-folder', { 'is-drop-target': isDropTarget, 'is-keyboard-focused': isKeyboardFocused })}
        data-testid={`flow-folder-${folder.path}`}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={toggle}
        onFocus={() => setIsKeyboardFocused(true)}
        onBlur={() => setIsKeyboardFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            toggle();
          }
        }}
      >
        <IndentBlocks depth={depth} />
        <div className="flow-row-body">
          {/* Upstream's folder chevron: the same glyph, size and grey, turned a quarter when open. */}
          <IconChevronRight
            size={16}
            strokeWidth={2}
            className={classnames('flow-folder-chevron', { 'is-expanded': expanded })}
          />
          <span className="flow-name">{folder.name}</span>
          <div className="flow-row-actions">
            <FolderMenu
              testIdSuffix={folder.path}
              onNewFolder={() => folderActions.onNewFolder(folder)}
              onReveal={() => folderActions.onReveal(folder.directory)}
            />
          </div>
        </div>
      </div>
      {expanded ? (
        <FlowNode
          node={folder}
          depth={depth + 1}
          isExpanded={isExpanded}
          onToggle={onToggle}
          renderRow={renderRow}
          folderActions={folderActions}
        />
      ) : null}
    </>
  );
};

/**
 * A tree level: its folders, then the flows sitting directly in it.
 *
 * `renderRow` is passed down rather than the handful of things a row needs, because every one of
 * them belongs to the section — the run map, the tab dispatch, the two dialogs — and threading them
 * through each level would make the recursion about the section's state rather than about the tree.
 */
// A function declaration, so the mutual recursion with `FlowFolder` reads in render order — folder
// row, then what is inside it — rather than being inverted to satisfy declaration order.
function FlowNode({ node, depth, isExpanded, onToggle, renderRow, folderActions }) {
  return (
    <>
      {node.folders.map((folder) => (
        <FlowFolder
          key={folder.key}
          folder={folder}
          depth={depth}
          isExpanded={isExpanded}
          onToggle={onToggle}
          renderRow={renderRow}
          folderActions={folderActions}
        />
      ))}
      {node.flows.map((flow) => renderRow(flow, depth))}
    </>
  );
}

/**
 * §4.1d: a scope's label, which is also the way into the top of its `flows/` — the menu makes a
 * folder there, and a row dropped on it moves to the top of its own bucket, which is the only way
 * out of a folder that sits directly in one.
 */
const FlowGroupLabel = ({ group, folderActions }) => {
  const { isDropTarget, drop } = useFlowDrop({
    directoryFor: (entry) => ((entry.collectionRoot || entry.workspaceRoot) === group.root ? baseDirectoryOf(entry) : undefined),
    onMove: folderActions.onMove
  });
  const directory = flowsDirectoryOf(group.root);

  return (
    <div
      ref={drop}
      className={classnames('flow-group-label', { 'is-drop-target': isDropTarget })}
      data-testid={`flow-group-${group.label}`}
    >
      <span className="flow-group-name">{group.label}</span>
      <div className="flow-row-actions">
        <FolderMenu
          testIdSuffix={group.label}
          onNewFolder={() => folderActions.onNewFolder({ directory })}
          onReveal={() => folderActions.onReveal(directory)}
        />
      </div>
    </div>
  );
};

/**
 * §4.1d: a bucket's label, with the folder menu for the top of the bucket's own directory, which no
 * folder row stands for — without it, an entry could only go in a folder somebody had already made.
 *
 * The libraries' directory is `flows/` itself, shared with the flows. A folder made here is
 * remembered as a libraries folder (`libraryFolders`), so it is drawn under this label while empty.
 */
const FlowSubgroupLabel = ({ group, section, folderActions }) => {
  const flowsDirectory = flowsDirectoryOf(group.root);
  const directory = section.key === 'libraries' ? flowsDirectory : `${flowsDirectory}/${section.key}`;

  return (
    <div className="flow-subgroup-label" data-testid={`flow-subgroup-${section.key}`}>
      <span className="flow-subgroup-name">{section.label}</span>
      <div className="flow-row-actions">
        <FolderMenu
          testIdSuffix={`subgroup-${section.key}`}
          onNewFolder={() => folderActions.onNewFolder({ directory })}
          onReveal={() => folderActions.onReveal(directory)}
        />
      </div>
    </div>
  );
};

const FlowSidebarSection = () => {
  const dispatch = useDispatch();
  const flows = useSelector((state) => state.flows.flows);
  const folders = useSelector((state) => state.flows.folders);
  const libraryFolders = useSelector((state) => state.flows.libraryFolders);
  const runs = useSelector((state) => state.flows.runs);
  const suiteRun = useSelector((state) => state.flows.suiteRun);

  /**
   * 003 §2's flow count, for a suite started from here.
   *
   * **Persisted, and not per scope.** How many flows a machine should have in flight at once is a
   * fact about that machine and the API it is pointed at, not about a project — a value that reset
   * with every workspace would be set again and again to the same number.
   *
   * **Offered as a few choices rather than typed.** §2's cost is that this multiplies with a flow's
   * own `config.concurrency`: four flows of five is twenty requests in flight. A short list keeps the
   * worst case somewhere a person has thought about, and `runLabel` says what it currently is.
   */
  const [flowsAtOnce, setFlowsAtOnce] = usePersistedState({ key: 'flows.suite.parallel', default: 1 });

  const sources = useSelector((state) => state.flows.sources);
  const folderExpansion = useSelector((state) => state.flows.folderExpansion);
  const collections = useSelector((state) => state.collections.collections);
  const workspaces = useSelector((state) => state.workspaces.workspaces);
  const activeWorkspaceUid = useSelector((state) => state.workspaces.activeWorkspaceUid);

  // The default workspace is the fallback upstream's collection list uses when the active uid names
  // a workspace that is no longer loaded.
  const activeWorkspace
    = workspaces.find((workspace) => workspace.uid === activeWorkspaceUid)
      || workspaces.find((workspace) => workspace.type === 'default');

  /**
   * The default location the form opens with, resolved before the form mounts rather than fetched
   * from inside it. `renderer:flow-folder` is a path join, so it settles in the same tick the click
   * does — and asking for it here is what keeps the form a plain controlled component with no
   * loading state of its own.
   *
   * `null` while closed, so the modal is not mounted; a directory string once it is.
   */
  const [newFlowDirectory, setNewFlowDirectory] = useState(null);

  /**
   * §4.4's dialog opens on what the file says, so it is `null` until the read resolves and holds the
   * flow together with its `meta:` from then on. Read on open rather than carried on the tree entry:
   * the watcher reads every flow in a scope on every change, and it reads the two fields a row is
   * drawn from for that reason.
   */
  const [flowProperties, setFlowProperties] = useState(null);

  /** §4.5's rename, which needs no read: a script's only editable name is the one already listed. */
  const [renamingScript, setRenamingScript] = useState(null);

  /** §4.7's duplicate — the source flow and the `meta:` the form opens on, or `null` while closed. */
  const [duplicatingFlow, setDuplicatingFlow] = useState(null);

  /**
   * §4.1d's new folder — its scope, the directory it goes in and that directory's folder key, or
   * `null` while closed. The key is absent for the top of `flows/`, which has no folder row to open.
   */
  const [newFolder, setNewFolder] = useState(null);

  /**
   * §4.1b's search text.
   *
   * The section's own state rather than the slice's: nothing outside this component reads it, and a
   * filter is not a thing to restore — one written back by the snapshot would open the app on a
   * listing missing flows, with the box that explains it below a section header the reader has not
   * expanded yet. It sits above `SidebarSection`'s body, which unmounts when the section is shut, so
   * closing and reopening the section keeps what was typed.
   */
  const [filter, setFilter] = useState('');

  /**
   * §4.4 refuses to open over unsaved YAML, and the refusal is the handling rather than a warning.
   *
   * The dialog edits the text **on disk**; a dirty editor means the disk is already behind what the
   * author is looking at, and the next auto-save would write the draft back over the properties they
   * had just set. Nothing on either surface would say that had happened. Saving or discarding first
   * is a decision only the author can make, so it is the one asked for.
   */
  /**
   * A flow's `meta:` as it is **on disk**, or nothing when the editor holds something else.
   *
   * §4.4 refuses to open over unsaved YAML, and the refusal is the handling rather than a warning.
   * The dialog edits the text on disk; a dirty editor means the disk is already behind what the
   * author is looking at, and the next auto-save would write the draft back over the properties they
   * had just set. Nothing on either surface would say that had happened. Saving or discarding first
   * is a decision only the author can make, so it is the one asked for.
   */
  /**
   * §4.1b: a suite saves the open drafts of its flows before it starts. A draft that does not parse
   * is not saved, so the author is told that its flow runs from the file.
   */
  const startSuite = async (action) => {
    try {
      const { unsavedDrafts } = await dispatch(action);
      if (unsavedDrafts.length) {
        toast(`Not saved, because the draft does not parse: ${unsavedDrafts.join(', ')}. The suite runs the saved file.`);
      }
    } catch (error) {
      toast.error(error?.message || 'An error occurred while starting the suite');
    }
  };

  const readSavedProperties = async (flow, doing) => {
    const source = sources[flow.pathname];
    if (source && source.content !== source.saved) {
      toast.error('This flow has unsaved YAML changes — save or discard them first');
      return undefined;
    }

    try {
      return await dispatch(readFlowProperties(flow));
    } catch (error) {
      toast.error(error?.message || `An error occurred while ${doing}`);
      return undefined;
    }
  };

  const openFlowProperties = async (flow) => {
    const properties = await readSavedProperties(flow, 'reading the flow properties');
    if (properties) {
      setFlowProperties({ flow, properties });
    }
  };

  /**
   * §4.7's duplicate opens the create form on the source's own `meta:`, and the copy the host makes
   * is of the file on disk.
   *
   * It refuses over an unsaved editor for §4.4's reason, sharpened: the properties dialog would have
   * written a draft back over the author's edits, and this reads a document the author is looking at
   * a different version of — a duplicate silently missing the last ten minutes of work, in a file
   * they would go on to edit as though it had them.
   */
  const openDuplicateFlow = async (flow) => {
    const properties = await readSavedProperties(flow, 'reading the flow');
    if (properties) {
      setDuplicatingFlow({ flow, properties, directory: path.dirname(flow.pathname) });
    }
  };

  const openCreateFlow = async () => {
    try {
      // A workspace with no path on record leaves the location blank, and Browse is the way in.
      setNewFlowDirectory(activeWorkspace?.pathname ? await dispatch(flowsFolderFor(activeWorkspace.pathname)) : '');
    } catch (error) {
      console.error(error);
      toast.error('An error occurred while resolving the flows folder');
    }
  };

  const workspaceFlows = useMemo(() => flowsInWorkspace(flows, activeWorkspace), [flows, activeWorkspace]);
  const workspaceFolders = useMemo(() => flowsInWorkspace(folders, activeWorkspace), [folders, activeWorkspace]);

  /**
   * §4.1b filters the **entries**, before they are grouped, so what disappears is the whole listing
   * of a thing that did not match: a folder whose flows all went is not left behind as an empty
   * folder row, and neither is a scope's group header or a `Libraries` label. §4.1d's empty folders
   * match nothing, so a search drops them all.
   */
  const groups = useMemo(
    () => groupFlows(matchingFlows(workspaceFlows, filter), filter.trim() ? [] : workspaceFolders, libraryFolders),
    [workspaceFlows, workspaceFolders, libraryFolders, filter]
  );

  /**
   * §4.1d: the row of the active tab, when it is a file this section lists. Any of the fork's tab
   * types counts — the run view, the raw editor and a script's or a fixture's editor are all views of
   * the one file the row stands for.
   */
  const activeTab = useSelector((state) => state.tabs.tabs.find((tab) => tab.uid === state.tabs.activeTabUid));
  const activePathname = isForkTab(activeTab) ? activeTab.pathname : undefined;
  const activeEntry = activePathname ? workspaceFlows.find((flow) => flow.pathname === activePathname) : undefined;
  const activeFolderKeys = activeEntry ? ancestorFolderKeysOf(activeEntry, bucketOf(activeEntry)).join('\n') : '';

  /**
   * §4.1d opens the folders the active row sits in, once per activation, so the highlight is seen.
   *
   * An effect, because the activation happens in upstream's tab strip, which this section does not
   * own and which no fork code runs inside. Keyed on the folders rather than on the fold state, so a
   * reader who then collapses one keeps it collapsed until a different flow becomes active.
   */
  useEffect(() => {
    if (activeFolderKeys) {
      dispatch(foldersExpanded({ keys: activeFolderKeys.split('\n') }));
    }
  }, [dispatch, activeFolderKeys]);

  /**
   * §4.1a's header actions act on the folders the section is currently showing, so the keys are
   * collected from the rendered groups rather than from the store — which holds every scope watched
   * since launch (§4.1).
   */
  const folderKeys = useMemo(
    () => groups.flatMap((group) => group.sections.flatMap((section) => folderKeysOf(section.tree))),
    [groups]
  );

  /**
   * §10's capture roots the section can retry from — the scopes it is showing, which the grouping
   * has already settled. Deriving them a second time from the active workspace would be a second
   * answer to a question `flowsInWorkspace` has answered, and the two would disagree the first time
   * either changed.
   */
  const scopeRoots = useMemo(() => groups.map((group) => group.root), [groups]);

  /** §10's newest suite across those scopes, or `null` while nothing has been run in any of them. */
  const [newestSuite, setNewestSuite] = useState(null);
  /**
   * A flow run on its own writes a suite directory too (001 §14.5), without the suite stream ever
   * saying so. The count of runs in flight changes when one ends, which is when its suite exists.
   */
  const runsInFlight = useSelector((state) => Object.values(state.flows.runs).filter((run) => run.state === 'running').length);

  useEffect(() => {
    let current = true;

    /**
     * Listed per scope and compared afterwards, rather than assuming the workspace's own: a
     * collection's flows record their runs under the collection's capture root, so "the last thing
     * I ran here" is as likely to be one of those as one of the workspace's.
     */
    Promise.all(
      scopeRoots.map((scopeRoot) =>
        dispatch(listFlowSuites(scopeRoot))
          .then((suites) => (suites || []).map((suite) => ({ scopeRoot, suite })))
          .catch(() => []))
    ).then((listed) => current && setNewestSuite(newestOf(listed.flat())));

    return () => {
      current = false;
    };
    // Re-listed when a suite or a single run ends, so a further retry names the suite that just ran
    // rather than the one it replaced.
  }, [dispatch, scopeRoots, suiteRun?.state, runsInFlight]);

  const notPassed = newestSuite ? newestSuite.suite.flows.filter(didNotPass) : [];

  const suiteRunning = Boolean(suiteRun && suiteRun.state === 'running');

  /**
   * §10's retry, in the header rather than on a row: it is about the last *suite*, which belongs to
   * the scope and to nothing the reader can point at in the list.
   *
   * Offered only once something has run — with no suite there is nothing a retry could name — and
   * **disabled rather than hidden** when that suite passed entirely, because "nothing to retry" is
   * an answer and an absent control is not one.
   *
   * A roster rebuilt from run directories (`partial`) is offered on the same terms. It can only
   * under-count: what is missing from it are the flows that never ran, and hiding the action would
   * trade a retry of the failures it does name for no retry at all.
   *
   * **While a suite is running the entry is Cancel.** The runner opens one suite directory and works
   * through it in order, so a second suite started over the first is not a state to offer.
   *
   * `MenuDropdown` derives an item's `data-testid` from the menu's own, so the ids §5 names ride the
   * label.
   */
  const suiteActions = () => {
    if (suiteRunning) {
      return [
        {
          id: 'cancel-suite',
          leftSection: IconPlayerStop,
          label: <span data-testid="flow-suite-cancel">Cancel</span>,
          onClick: () => dispatch(cancelSuiteRun(suiteRun.suiteId))
        }
      ];
    }

    if (!newestSuite) {
      return [];
    }

    return [
      {
        id: 'open-suite',
        leftSection: IconListCheck,
        label: <span data-testid="flow-suite-open">Suite results</span>,
        onClick: () => dispatch(openSuiteTab(newestSuite.suite.dir))
      },
      {
        id: 'rerun-failed',
        leftSection: IconRefresh,
        label: <span data-testid="flow-rerun-failed">{`Rerun failed flows (${notPassed.length})`}</span>,
        disabled: notPassed.length === 0,
        onClick: () =>
          startSuite(rerunFailedFlows({ scopeRoot: newestSuite.scopeRoot, suite: newestSuite.suite }))
      }
    ];
  };

  /**
   * 003 §2's flow count — a value rather than an action, which is why it is a row of choices and not
   * an item that does something when clicked.
   *
   * It sits in this menu because the header is a row of icon buttons and a number input is not one:
   * §4.1b's arrangement is one control, one job. What keeps it from being a setting nobody can find
   * is `runLabel` — the play button beside the menu says what the count currently is.
   *
   * **Offered while a suite runs, and it takes effect on the next one.** Hiding it would make the
   * menu change shape mid-suite for a value nothing in flight reads, which §4.1a's folder actions
   * already argue against.
   */
  const parallelActions = () =>
    [1, 2, 4, 8].map((count) => ({
      id: `flows-at-once-${count}`,
      leftSection: IconStack2,
      label: (
        <span data-testid={`flow-parallel-${count}`}>
          {count === 1 ? 'Run one flow at a time' : `Run ${count} flows at a time`}
        </span>
      ),
      // The current value is marked rather than removed: a list that dropped the chosen row would
      // renumber itself under the cursor every time it was used.
      disabled: count === flowsAtOnce,
      onClick: () => setFlowsAtOnce(count)
    }));

  /**
   * Both actions are offered whenever there are folders at all, rather than one of them switching to
   * the other once everything is open.
   *
   * A menu item that changes meaning between two openings of the same menu is a control you have to
   * read before clicking, and the state it reflects — every folder in every scope — is not one the
   * reader can see. Upstream's own collection menu carries `Collapse` unconditionally for the same
   * reason.
   */
  const folderActions = folderKeys.length
    ? [
        {
          id: 'expand-folders',
          leftSection: IconFoldUp,
          label: 'Expand All Folders',
          onClick: () => dispatch(foldersExpanded({ keys: folderKeys }))
        },
        {
          id: 'collapse-folders',
          leftSection: IconFoldDown,
          label: 'Collapse All Folders',
          onClick: () => dispatch(foldersCollapsed({ keys: folderKeys }))
        }
      ]
    : [];

  const suiteProgress = suiteRunning
    ? `${suiteRun.flows.filter((flow) => flow.state === 'done').length} / ${suiteRun.flows.length}`
    : undefined;

  const runnable = useMemo(() => runnableFlowsOf(groups), [groups]);

  /**
   * The count is offered only where it can change something. With one flow to run, or none, every
   * choice means the same thing, and the menu would open onto a setting about flows that are not
   * there.
   */
  /**
   * §10: a run or a suite from wherever it is on disk. Always offered, because it is the one entry
   * here that needs nothing in the workspace — a capture made elsewhere is what it is for.
   */
  const openFromDisk = {
    id: 'open-run-from-disk',
    leftSection: IconFolder,
    label: <span data-testid="flow-open-run-from-disk">Open run from folder…</span>,
    onClick: () => dispatch(openRunFromDisk()).catch((error) => toast.error(error?.message || 'The folder could not be opened'))
  };

  const menuActions = [
    ...suiteActions(),
    openFromDisk,
    ...(runnable.length > 1 ? parallelActions() : []),
    ...folderActions
  ];

  /**
   * §4.1b's play button says what it would run, and when it would run nothing it says why instead.
   *
   * The two ways to have nothing runnable are undone by different gestures — clear the box, or go
   * and write a flow — and a control that is merely dim answers neither. The count is what makes the
   * button legible while the section is collapsed, which is the one state where the reader can see
   * the header and not the listing it is about.
   */
  const runLabel = () => {
    if (!runnable.length) {
      return filter.trim() ? 'No flows match the search' : 'No flows to run';
    }
    const label = `Run ${runnable.length} flow${runnable.length === 1 ? '' : 's'}`;
    // The count is set in the overflow menu, so the control that *uses* it is where its current
    // value is legible — a setting behind a menu with nothing saying what it is now is a setting
    // nobody trusts. One at a time is the default and needs no saying.
    return flowsAtOnce > 1 ? `${label}, ${flowsAtOnce} at a time` : label;
  };

  /**
   * Creating is the section's one *additive* action and the folder actions are about the tree that is
   * already there, so they are two controls rather than one menu: the header reads left to right as
   * add, then act on what is listed, which is the arrangement §4.1a's neighbour sections already use.
   *
   * **The `+` is the action, not a menu of one.** With the folder items moved out it had a single
   * entry left, and a dropdown that exists to be dismissed is a click spent on nothing —
   * `MockServersSection` binds its `+` straight to the thing it creates for the same reason.
   *
   * **The overflow menu is absent rather than empty when there is nothing behind it.** An enabled
   * control that opens onto nothing is a worse answer than no control, and both lists are already
   * empty in exactly that case — no folders to fold, and nothing ever run in the scopes on show.
   *
   * §10's progress sits in the header rather than in the menu holding Cancel: a suite runs for
   * minutes and the whole point of the count is to be readable without opening anything.
   *
   * **§4.1b's play button goes where the header already acts on what is listed** — after the `+`,
   * beside the menu whose folder actions have the same subject. It is *absent* while a suite runs
   * rather than disabled: the header already holds that suite's progress and its Cancel, and a second
   * control over one suite directory is either a duplicate of the stop beside it or an offer to start
   * a second suite, which the runner has no state for.
   */
  const sectionActions = (
    <>
      {suiteProgress ? <SuiteProgress data-testid="flow-suite-progress">{suiteProgress}</SuiteProgress> : null}

      <ActionIcon label="Add new Flow" onClick={openCreateFlow} data-testid="flows-header-add">
        <IconPlus size={14} stroke={1.5} aria-hidden="true" />
      </ActionIcon>

      {suiteRunning ? null : (
        <ActionIcon
          label={runLabel()}
          disabled={runnable.length === 0}
          onClick={() => startSuite(runFlowSelection(runnable, flowsAtOnce))}
          data-testid="flows-header-run"
        >
          <IconPlayerPlay size={14} stroke={1.5} aria-hidden="true" />
        </ActionIcon>
      )}

      <MenuDropdown data-testid="flows-header-actions-menu" items={menuActions} placement="bottom-end">
        <ActionIcon label="More actions" data-testid="flows-header-actions">
          <IconDotsVertical size={14} stroke={1.5} aria-hidden="true" />
        </ActionIcon>
      </MenuDropdown>
    </>
  );

  /**
   * The tab strip renders per active collection, `findTabByPathname` bails without a
   * `collectionUid`, and the snapshot middleware groups tabs by collection — so a tab without one is
   * outside the model rather than merely unusual. `collectionScope` is where that resolution lives,
   * shared with §8.5's network rows, which need a collection for the same kind of reason.
   *
   * The flow names its own workspace rather than the fallback reading the *active* one. The two agree
   * for everything this section lists, and the resolution is shared with surfaces where they need
   * not: §8.5's network rows outlive the workspace switch that follows the run.
   */
  const openFlow = (flow, type) => {
    // §4.1: the mark a finished run left is cleared by opening the flow — the reader is back, which
    // is the whole of what an ambient mark was waiting for. Only the run view counts as opening it:
    // §4.3's editor and §4.5's script are views of a file and say nothing about a run.
    if (type === 'flow') {
      dispatch(runOutcomeSeen({ pathname: flow.pathname }));
    }

    dispatch(
      addTab({
        uid: uuid(),
        type,
        pathname: flow.pathname,
        // §4.3's raw editor and §4.5's script are views of a file and are labelled with it; the run
        // view is a view of the flow, so its tab reads the way the sidebar row that opened it does.
        tabName: type === 'flow' ? flowLabel(flow) : flow.filename,
        collectionUid: collectionUidForScope({
          collectionRoot: flow.collectionRoot,
          workspaceRoot: flow.workspaceRoot,
          collections,
          workspaces
        }),
        // Permanent rather than a preview tab. Upstream gets this from `nonReplaceableTabTypes`,
        // which flows must stay out of: that list is singleton *per type*, and it would collapse
        // every flow in a collection into one tab. Pathname dedupe is what a flow wants.
        preview: false
      })
    );
  };

  const toggleFolder = (key) => dispatch(folderToggled({ key }));

  const reveal = async (scope, pathname) => {
    try {
      await dispatch(revealFlowPath({ scope, pathname }));
    } catch (error) {
      toast.error(error?.message || 'An error occurred while revealing the file');
    }
  };

  /**
   * §4.1d's drop. The folders the file lands in are opened afterwards, so it is seen arriving — and
   * computed from the moved entry rather than the drop target, because a library dropped on a folder
   * of the flows is drawn under the `Libraries` label.
   */
  const moveEntry = async (entry, directory) => {
    try {
      const pathname = await dispatch(moveFlowEntry({ entry, directory }));
      if (pathname !== entry.pathname) {
        // The file keeps its name and its `meta:`, so every tab keeps the label it had.
        dispatch(retargetFlowTabs({
          from: entry.pathname,
          to: pathname,
          tabNameFor: (type) => (type === 'flow' ? flowLabel(entry) : entry.filename)
        }));
      }
      const keys = ancestorFolderKeysOf({ ...entry, pathname }, bucketOf(entry));
      if (keys.length) {
        dispatch(foldersExpanded({ keys }));
      }
    } catch (error) {
      toast.error(error?.message || 'An error occurred while moving the file');
    }
  };

  /**
   * §4.1d's folder actions for one bucket of one scope — its rows, its folders and its label. The
   * bucket is what a new folder made there is remembered under.
   */
  const folderActionsFor = (group, bucket) => ({
    onNewFolder: (folder) =>
      setNewFolder({ scope: group.scope, parent: folder.directory, parentKey: folder.key, bucket }),
    onReveal: (directory) => reveal(group.scope, directory),
    onMove: moveEntry
  });

  /**
   * §4.1a's fold, except while §4.1b is filtering — a filtered listing is drawn open.
   *
   * Every row left is one the reader just asked for, and a folder that kept a match hidden would
   * answer a search with a directory to open; the play button would also be counting flows nobody
   * could see. The fold itself is untouched and takes effect again the moment the box is cleared.
   */
  const isFolderExpanded = (key) => Boolean(filter.trim()) || Boolean(folderExpansion[key]);

  /**
   * One row of a bucket's tree, at the depth the tree put it. §4.5's scripts carry a rename and
   * nothing else, and every other row carries §4.3's editor and §4.4's properties.
   */
  const renderRow = (flow, depth) => {
    const relativePath = relativePathOf(flow);
    const rowProps = {
      entry: flow,
      depth,
      isActive: flow.pathname === activePathname,
      testId: `flow-row-${relativePath}`
    };
    const onReveal = () =>
      reveal({ workspaceRoot: flow.workspaceRoot, collectionRoot: flow.collectionRoot }, flow.pathname);

    /**
     * §4.5: a script row opens the file and carries no flow menu. Neither item on it means anything
     * here — there is no `meta:` to edit and no YAML to edit it as — and a menu holding nothing is
     * worse than no menu.
     */
    if (flow.script) {
      return (
        <DraggableFlowRow key={flow.pathname} {...rowProps} onClick={() => openFlow(flow, 'flow-script')}>
          <span className="flow-name">{flow.filename}</span>
          <div className="flow-row-actions">
            <ScriptMenu relativePath={relativePath} onRename={() => setRenamingScript(flow)} onReveal={onReveal} />
          </div>
        </DraggableFlowRow>
      );
    }

    /**
     * §4.6: a fixture row opens the file as text, and its menu holds §4.1d's reveal alone. Like a
     * script it has no `meta:` to edit and no YAML to edit it as; unlike one it has no rename either,
     * because `!file` and `bodyFile` name a fixture by the path written in each flow that reads it
     * and nothing here would rewrite them.
     */
    if (flow.fixture) {
      return (
        <DraggableFlowRow key={flow.pathname} {...rowProps} onClick={() => openFlow(flow, 'flow-fixture')}>
          <span className="flow-name">{flow.filename}</span>
          <div className="flow-row-actions">
            <RowMenu items={[revealItem(`flow-reveal-${relativePath}`, onReveal)]} />
          </div>
        </DraggableFlowRow>
      );
    }

    /**
     * §8.5's connector file opens as plain YAML, and its menu holds §4.1d's reveal alone. Like a
     * fixture it has no `meta:` to edit and no rename — the engine finds it by its exact path, so a
     * renamed one is a file the run no longer reads, and for the same reason its row does not drag.
     */
    if (flow.connectors) {
      return (
        <DraggableFlowRow key={flow.pathname} {...rowProps} onClick={() => openFlow(flow, 'flow-connectors')}>
          <span className="flow-name">{flow.filename}</span>
          <div className="flow-row-actions">
            <RowMenu items={[revealItem(`flow-reveal-${relativePath}`, onReveal)]} />
          </div>
        </DraggableFlowRow>
      );
    }

    const run = runs[flow.pathname];

    return (
      <DraggableFlowRow key={flow.pathname} {...rowProps} runState={run?.state} onClick={() => openFlow(flow, 'flow')}>
        <span className="flow-name">{flowLabel(flow)}</span>
        {/* 001 §12.6: a suite skips this flow, so the row says so and the reason is a hover away. */}
        {flow.skip ? (
          <span className="flow-skip-badge" title={flow.skip.reason} data-testid={`flow-skip-${relativePath}`}>
            skipped
          </span>
        ) : null}
        <div className="flow-row-actions">
          {/* §4.1: the running indicator stands while the run executes; the pass/fail mark it leaves
              behind is cleared the next time the flow is opened. A run still on the tab from earlier
              in the session is not a thing to keep pointing at. */}
          {run && (run.state === 'running' || !run.outcomeSeen) ? (
            <span className={`flow-run-mark ${run.status || run.state}`} />
          ) : null}
          <FlowMenu
            relativePath={relativePath}
            onEditYaml={() => openFlow(flow, 'flow-yaml')}
            onEditProperties={() => openFlowProperties(flow)}
            onDuplicate={() => openDuplicateFlow(flow)}
            onReveal={onReveal}
          />
        </div>
      </DraggableFlowRow>
    );
  };

  return (
    <>
      {newFlowDirectory === null ? null : (
        <CreateFlow defaultDirectory={newFlowDirectory} onClose={() => setNewFlowDirectory(null)} />
      )}
      {duplicatingFlow === null ? null : (
        <CreateFlow
          defaultDirectory={duplicatingFlow.directory}
          source={duplicatingFlow}
          onClose={() => setDuplicatingFlow(null)}
        />
      )}
      {flowProperties === null ? null : (
        <FlowProperties
          flow={flowProperties.flow}
          properties={flowProperties.properties}
          onClose={() => setFlowProperties(null)}
        />
      )}
      {renamingScript === null ? null : (
        <RenameScript script={renamingScript} onClose={() => setRenamingScript(null)} />
      )}
      {newFolder === null ? null : (
        <CreateFlowFolder
          scope={newFolder.scope}
          parent={newFolder.parent}
          onCreated={(pathname) => {
            if (newFolder.bucket === 'libraries') {
              dispatch(libraryFolderCreated({ pathname }));
            }
            if (newFolder.parentKey) {
              dispatch(foldersExpanded({ keys: [newFolder.parentKey] }));
            }
          }}
          onClose={() => setNewFolder(null)}
        />
      )}
      <SidebarSection
        id="flows"
        title="API Flows"
        icon={IconSitemap}
        actions={sectionActions}
        className="flows-section"
      >
        <StyledWrapper>
          {/* The box is offered while there is anything to narrow — and while it still holds text,
              whatever became of the listing. A search field that took itself away with the last row
              it matched would leave a filter in force and no way to clear it. */}
          {workspaceFlows.length > 0 || filter !== '' ? <FlowSearch value={filter} onChange={setFilter} /> : null}

          {/* A search that matched nothing is a different answer to a scope that holds nothing, and
              the reader has just typed the thing that makes them different. */}
          {groups.length === 0 ? (
            <div className="flows-empty">{filter.trim() ? 'No flows match the search' : 'No flows found'}</div>
          ) : null}

          {groups.map((group) => (
            <div key={group.root} className="flow-group">
              <FlowGroupLabel group={group} folderActions={folderActionsFor(group, 'flows')} />
              {group.sections.map((section) => (
                <div key={section.key} className="flow-subgroup">
                  {section.label ? (
                    <FlowSubgroupLabel group={group} section={section} folderActions={folderActionsFor(group, section.key)} />
                  ) : null}
                  <FlowNode
                    node={section.tree}
                    depth={0}
                    isExpanded={isFolderExpanded}
                    onToggle={toggleFolder}
                    renderRow={renderRow}
                    folderActions={folderActionsFor(group, section.key)}
                  />
                </div>
              ))}
            </div>
          ))}
        </StyledWrapper>
      </SidebarSection>
    </>
  );
};

export default FlowSidebarSection;
