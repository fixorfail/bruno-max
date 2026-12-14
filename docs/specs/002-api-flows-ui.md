# 002 — API Flows UI (run & observe)

**Status:** **Implemented.** The sidebar, the flow tab, the graph, the run controls, the step
detail pane and the run history are built on [001](./001-api-flows.md)'s engine boundary; §15 holds
what is deliberately deferred. The builder this document left to its own spec is
[005](./005-api-flow-builder.md), which narrows two rules here and says so in its §9.5.
**Owner:** Jake Campbell
**Last revised:** 2026-12-09

The app surface for [001](./001-api-flows.md): open a `.flow.yml`, see its graph, run it against the
app's environment and auth, watch it execute, and diagnose a failure down to the attempt that caused
it. Authoring stays in the text editor — this spec covers reading and running, not editing.

Its companion, [002-C](./002-api-flows-ui-conformance.md), holds the scenarios this behavior was
derived from, written to be implemented as Playwright specs.

---

## How to read this

001 is the prerequisite. This document cites its sections constantly and redefines none of them; if a
statement here looks like it invents a rule, it is quoting one.

| If you are… | Read |
|---|---|
| **Using the feature** | §4 surfaces · §5 the graph · §7 running · §9 step detail · §10 past runs |
| **Implementing the renderer** | §4–§10 in order, then §11.3 for the channels you call |
| **Implementing the engine additions** | §11 entire — it is the only part that changes `@bruno-max/flow` |
| **Reviewing a proposed change** | §13 first. If the option is already there, the argument has been had |
| **Judging whether it's ready** | §14 open questions · §15 future work · the companion's §9 |
| **Re-checking after an upstream merge** | §12.1, and the companion's R5 |

### Sections

| | |
|---|---|
| **§1–§3** | Problem, goals, non-goals |
| **§4** | Where flows appear — sidebar, tab, run-state ownership |
| **§5** | The graph — nodes, layout, the five edge kinds, sub-flows |
| **§6** | Diagnostics, and what a broken flow does |
| **§7** | Running — the control, configuration, what the app supplies |
| **§8** | Watching a run — events, node states, concurrency, iterations, the DevTools network tab |
| **§9** | Inspecting a step |
| **§10** | Past runs from `.bruno-runs/` |
| **§11** | **The engine boundary** — `describeFlow`, the capture reader, IPC, what 002 changed in 001 |
| **§12** | Fork isolation and the manifest delta |
| **§13–§15** | Rejected alternatives, open questions, future work |

### The contracts

Most of this is reasoning about presentation, which can be reworked freely. These parts are
commitments something outside this feature depends on:

| Contract | Where | Consumed by |
|---|---|---|
| `describeFlow`, `listRuns`, `readRun`, `readCapture`, `listSuites`, `readSuite` | §11.1, §11.2 | `bruno-electron`, `bru flow run --retry-failed`, and the future builder |
| The `ListDirectory` port | §11.2 | Every host of `@bruno-max/flow` |
| IPC channel names | §11.3 | The renderer, and the e2e suite |
| Upstream files touched | §12.1 | Re-checked after every merge from upstream |
| `data-testid` on graph nodes | companion §2 | Every Playwright spec in `e2e/tests/flows/` |

Everything 001 already fixed — the format, `FlowEvent`, `StepResult`, the status and reason
vocabulary, the capture layout — remains 001's contract and is cited, not restated.

---

## 1. Problem

001 ships flows that run only from `bru`. That is enough for CI and not enough for the person
writing the flow: the graph a `.flow.yml` describes is not visible anywhere, the run's progress is a
scrolling log, and a failed step is diagnosed by finding the right `.bruno-runs/` directory in a
terminal and reading JSON out of it.

Three specific consequences, each of which this spec answers:

**The graph is invisible.** 001 §9.1's rule that *a step with no `depends` depends on the step
immediately above it* is what makes a flow readable top-to-bottom, and it is also why inserting a
step silently rewires the chain. 001 §19 defers a validator heuristic for exactly this, on the
grounds that one example is thin evidence for a rule that will produce false positives. A viewer
answers the same problem without a heuristic: if the implicit edge is *drawn*, an insertion that
rewires the sequence is visible the moment it happens.

**A run is a log.** Under `concurrency: 5` the CLI's interleaved output is the only view of which
branches are in flight. A 20-attempt poll (§11.1) is 20 lines that look like failure until the last
one.

**Captures are inaccessible from the app.** 001 §14.5 writes every step of every run — the
materialized request, each attempt's response, assertion outcomes — and 001 §19 lists surfacing them
in the app as deferred. Until it is done, the app can tell you a step went red and nothing about why.

## 2. Goals

1. **Understand a flow without reading YAML.** The graph, its data edges, and the conditions on them
   are legible at a glance, including the parts of 001's semantics that are implicit in the file.
2. **Run with the app's context.** The same environment, auth and cookie handling a request gets,
   assembled the way 001 §13.2 requires — as tiers, by the host.
3. **Watch a run honestly.** Concurrency, retries, iterations and skips are shown as they are, not
   flattened into a pass/fail list.
4. **Diagnose without leaving the app.** Any step of the current run, or of a past one, opens to its
   request, response and assertion outcomes at attempt granularity.
5. **No behavioral fork.** Every semantic decision stays in `@bruno-max/flow`. The UI renders what
   the engine reports and computes nothing 001 defines.
6. **Near-zero upstream footprint.** Three lines in one upstream file beyond what 001 §13.4 already
   claims (§12).

## 3. Non-goals

- **Authoring and editing.** Creating steps, wiring connectors, editing `depends` from the graph.
  The file stays authoritative and the text editor stays the way it is edited; a builder is its own
  spec, and 001 §3's judgement that the UI is "deliberately trial-and-error" applies most to the
  editing surface. Everything here is read-only against the flow document.
- **A flow-shaped reporter.** 001 §19's row stands; this spec renders runs, it does not export them.
- **Cross-run analytics** — trends, flake detection, duration history. §10 reads run directories; it
  does not aggregate across them.
- **Scheduling or remote execution.** Runs are started by a person, in this app, on this machine.

## 4. Surfaces

Flows occupy three places, and each is a fork-owned component registered through
`bruno-app/src/fork/registry.js` (001 §13.3).

| Surface | What it is |
|---|---|
| **Flows sidebar section** | A section beside Collections, API Specs and Mock Servers, listing every discovered flow grouped by scope. |
| **Flow tab** (`flow`) | Opening a flow. Holds the graph, the document, the run controls, and the run record. |
| **Step detail** | A pane inside the flow tab, not a tab of its own — a step is only meaningful in the context of the run that produced it. |

### 4.1 The sidebar section

**One section, grouped by scope, rather than flows nested inside their collection.** 001 §5.1 gives
flows two scopes — `workspace/flows/` and `<collection>/flows/` — and the tempting rendering puts
collection-scoped flows inside the collection's own tree, next to the requests they exercise.

That is rejected on fork cost. The collection tree is upstream's
`Sidebar/Collections/Collection/CollectionItem/`, a recursive renderer that is one of the
most-churned components in the app; injecting a foreign node type into it means fork logic inside
upstream's hottest file, re-merged forever, for an adjacency that a group header communicates nearly
as well. A single fork-owned section keeps the entire surface in a file upstream does not have.

The section is titled **API Flows**, matching upstream's *API Specs* beside it: the sidebar names
features, and a bare *Flows* reads as a folder someone happened to create.

```
API FLOWS
  Workspace
    > company                            (a flows/company/ directory — §4.1a)
    Checkout, end to end                 (meta.name)
    Libraries
      login.flow.yml                     (meta.library: true, and declares no name)
  payments
    Refund a settled payment             (meta.name)
```

**A flow reads by the `meta.name` it declares, and by its filename when it declares none** — in the
sidebar and on its tab alike, so the two never disagree about what a flow is called. `meta.name` is
the author's own sentence about what the flow does and is the better label wherever there is room for
one; the filename is a fallback rather than an identity, which is also why nothing keys on it. §4.3's
raw editor keeps the filename in its tab regardless: that tab is a view of the *file*.

**Library flows (001 §12.5 — a flow declaring `meta.library: true`) are listed last within their
scope, under a `Libraries` label.** They are a different kind of thing to run: a glob run skips them,
and running one directly means supplying its `params:` first — so a single interleaved list answers
"what can I run here" with a mixture of flows and the parts other flows are built from. This is the
app's equivalent of `bru flow list` marking them, and it replaces the per-row tag that did the job
before: a label over the group and a badge on every row inside it say the same thing twice.

Only the libraries are labeled. The scope's own header already names what the flows above it are, and
a second header over them would be a heading per item type where one of the two types is the
exception — the same reason §5.1's markers mark what a step *has* rather than labeling every step
with what it is.

**The flag comes from the watcher's tree entry** (§11.3), beside `meta.name` and for the same reason:
this section lists flows nobody has opened, and `describeFlow` — the app's only other source of it —
resolves each flow's sub-flows and OpenAPI documents, which `readSpec` fetches over the network.
Reading it from a description instead put the mark on a flow only after it had been opened, which is
exactly when the reader no longer needs telling.

**The section lists the active workspace's flows only** — its own `flows/`, and those of the
collections the workspace holds. §11.3 has the renderer name the scopes to watch and nothing stops
watching one, so the store accumulates every scope opened since launch; a section rendering all of
them shows one workspace's flows under another's name and does not change when the workspace does. A
collection-scoped flow is matched by its collection rather than by the workspace root recorded in its
scope, because a collection's scope records the collection's own path there. Watching is deliberately
left running: §4.2 keeps a run alive across a closed tab, and a workspace switch is no more a reason
to stop reporting one.

**A flow's row carries its run status**, and so does its tab label: a running indicator while the run
executes, and a pass/fail mark when it ends, cleared the next time the flow is opened. §4.2 keeps a
run alive across a closed tab, so without this a run can be in flight with nothing in the app saying
so.

Ambient status rather than a notification, deliberately. A run is user-initiated and usually short,
so a toast on every completion interrupts to say something the person already knows; the case worth
covering is the run you walked away from, and a mark that waits for you covers it without demanding
anything. The collection runner has the same situation today and surfaces nothing at all — this is
the piece it is missing, not a new class of interruption. An OS-level notification would be a genuine
third surface with a preference to govern it, and §15 records it as the thing to reach for if long
flows turn out to be the norm.

**The section header's overflow menu carries `Rerun failed flows (N)`** — the flows of the newest
suite across the scopes the section is showing (§10) that did not pass, run again in one suite of
their own. `N` is that count, on the item itself, because how much is about to run is the one thing
a reader wants to know before clicking.

**In the header rather than on a row**, because the thing being re-run is a *suite*: it belongs to
the scope, and the flow the reader happens to be pointing at may not be in it. It is offered only
once something has run — with no suite there is nothing a retry could name — and **disabled rather
than hidden** when that suite passed entirely, because "nothing to retry" is an answer and a control
that is not there is not one.

A roster the engine had to rebuild from run directories (`partial`, §11.2) is offered on exactly the
same terms. Such a roster can only ever *under*-count: what is missing from it are the flows that
never ran at all, so hiding the action there would trade a retry of the failures it does name for no
retry whatsoever.

**While a suite is running the header shows `done / total` and the menu entry becomes `Cancel`.**
The app runs one suite at a time (§10), so a second suite started over the first is not a state to
offer in its place. The progress count sits in the header rather than behind the menu holding
Cancel: a suite runs for minutes, and a count nobody can read without opening something is not a
progress indicator.

Discovery mirrors API Specs exactly: a chokidar watcher in the Electron main process over each
scope's `flows/` directory, emitting tree events the renderer folds into a slice — the shape of
`bruno-electron/src/app/apiSpecsWatcher.js` and `slices/apiSpec.js`. A flow appears, disappears and
renames in the sidebar without the app being restarted, and a `git checkout` that swaps a branch's
flows is reflected the same way.

**The watcher reads `meta.name` through the engine (001 §13.2's `readFlowMeta`), not with a parser of
its own.** 001 §5.4's local tags are part of the format, and an ordinary YAML reader rejects `!file`
as an unknown tag — so a watcher parsing for itself would report every flow carrying a fixture as
unreadable and name it after its file, a failure with no error anywhere and no sign but a name that
looks like the one a flow gets when it declares none.

**The watcher reads `meta.name`, `meta.library` and `meta.skip`, and indexes what a flow is searchable
on (§4.1b) — nothing else the file says.** A flow that 001 §12.6's skip parks carries a `skipped`
badge on its row, with the reason as the badge's tooltip, because a suite does not run it and a row
that did not say so would hide that. `apiSpecsWatcher` parses each file to extract `info.title`,
and the flow watcher reads its handful of fields for the same reason: the sidebar names, groups and
filters every flow it lists, including the ones nobody has opened. All three come out of **one**
parse of the text the watcher has already read, which is why 001 §13.2's extraction is a parse rather
than a describe; a watcher reading each flow a second time would spend that saving again. Everything
else the app draws still comes from `describeFlow` (§11) when the flow is opened, and taking any of
this from there instead would mean resolving each listed flow's sub-flows and OpenAPI documents —
which §11.3's `readSpec` will fetch over the network — to render a directory listing.

The read is tolerant, and its failure is ordinary rather than exceptional: a malformed flow must still
appear in the sidebar so it can be opened and its diagnostics read (§6), and it appears under its
filename with no name of its own. That is the same answer as for a flow that simply declares none, so
the watcher never has to decide what to show for a file that does not parse.

### 4.1a Folders

**A flow's directory under `flows/` is a collapsible row in the section**, so
`flows/company/create_company.flow.yml` reads as `create_company` inside a `company` folder rather
than as another entry in one flat list.

Nothing about discovery changes. The watcher has always walked `flows/` recursively and watches it
twenty deep, so a flow in a subdirectory has always reached the sidebar — it simply arrived as a
sibling of the top-level ones, with the grouping its author had already expressed on disk saying
nothing in the app. Past some tens of flows the flat list is the only thing between the reader and
the flow they want, and the directory that would have answered it is right there in the path.

**The renderer derives the folder; the watcher does not report one.** `FlowTreeEntry` (§11.3) already
carries the pathname and the scope root the directories sit between, so a `directory` field would
widen an IPC contract to carry what both ends can compute — and every entry already in the slice
would keep its old shape until its scope was listed again. §4.1d adds one exception: an empty folder
has no file to derive it from, so the watcher reports folders on a channel of their own, and the
sidebar draws a folder from that report only when no file places it.

**Each of §4.1's three buckets is a tree of its own** — the flows, the libraries and the scripts
alike — counted from its own base: `flows/` for the flows and the libraries, `flows/scripts/` for
§4.5's scripts. A library in `flows/auth/` reads as an `auth` folder under the `Libraries` label, and
a helper in `flows/scripts/auth/` as one under `Scripts`. Measuring a script from anywhere else
would restate the `Scripts` label as a `scripts` folder row directly beneath it, and a helper is
placed among the helpers rather than among the flows.

**A folder starts collapsed and renders nothing inside it while it is.** That is what upstream's own
collection folders do — `slices/collections` creates every folder item collapsed — so it is what a
reader of this sidebar already expects a folder row to do, and it is what makes the folders worth
having: a section that opened every directory by default would be the flat list again, one indent
further in. Folders sort above the flows beside them, each set by the name it is listed under.

**That holds while nothing is filtering.** §4.1b draws every surviving folder open and argues there
why; the stored fold is untouched by it and governs again the moment the box is cleared.

**Collapse state lives in the flows slice, keyed by the folder's bucket and its absolute path.**
Absolute, because two scopes routinely name a folder alike — a workspace's `company` and a
collection's are different folders, and one opening the other is the kind of failure nobody reports
as a bug. Per bucket, because a directory holding both an ordinary flow and a library is drawn as two
rows either side of the `Libraries` label, and a row that opens because a *different* row was clicked
is an unexplained jump whatever the two share on disk. In the slice rather than the section because `SidebarSection` unmounts its children when it is
collapsed, and state owned by the component would forget every open folder on the one gesture most
likely to precede reopening it. It is session state, not written to disk, exactly like the collapse
state of a collection folder.

**The section header carries `Expand All Folders` and `Collapse All Folders`**, in the overflow menu
beside the `+`. A tree the reader cannot open in one gesture makes folders a cost rather than
a convenience whenever the question is "what is in this workspace at all". They sit apart from the
`+` because that control adds a flow and these act on the tree already listed — the same split, and
the same three-dot menu, the collections header uses; with the folder items gone the `+` has one
thing to do and does it on the click rather than through a menu of one. They share that menu with
§4.1's rerun entry and §10's suite results, which are actions on what the section is already
showing too, and with §10's `Open run from folder…`. That last entry is why the menu is always
drawn: it is the one item that needs nothing in the workspace, so the menu never opens onto nothing.

Both folder items are offered whenever there are folders at all, rather than one item that switches
to the other once everything is open: an item that changes meaning between two openings of the same
menu has to be read before it is clicked, and it would reflect a state — every folder in every scope — that the reader cannot see. Upstream's
collection menu carries its own `Collapse` unconditionally for the same reason. They act on the
folders the section is showing, not on every scope in the store (§4.1).

**A row is identified by its path within its bucket** — `create_company.flow.yml` at the top,
`company/create_company.flow.yml` below a folder — on the row itself and on the items of its menu.
Two folders holding a `create.flow.yml` is the ordinary reason to have folders, and a duplicate
`data-testid` does not fail where it is created but in whichever test reaches for it second. A flow
at the top of its bucket has no folders, so this is its filename and the identifiers that predate
folders are unchanged.

Paths are compared as POSIX text on every platform. A pathname arrives with the separators of the
platform that reported it, and `path` in the renderer is browserify's POSIX build — which would read
a Windows `flows\company\create.flow.yml` as one long filename.

### 4.1b Searching, and running what is shown

**A search row sits directly below the section header, and a play button in the header runs what it
is showing.** Folders answered "where is this flow" for a reader who knows the directory; past some
tens of flows the question is more often "which of these are the checkout ones", and a directory tree
is the wrong index for it — the answer is spread across `meta.tags`, a step's tracker id and a name
nobody put in a path.

**What a flow is matched on is 001 §14.1's list, not the row's text.** The typed text is compiled to
a case-insensitive pattern and tried against the entry's `terms` (§11.3) — the flow's id, `meta.name`,
tags and `testId`, and each step's id, name and `meta:` scalars — which is precisely what makes this box
and `bru flow run --grep` select the same flows. A person who narrows the sidebar to four flows and
then runs those four on the command line gets those four.

**So a flow matches on text no row displays**, and that is the intended behavior rather than a
side effect: the row shows one name, and the reader is searching for a flow, not for a label. **The
row is not annotated with which term found it.** A term arrives as a bare string with no field name
beside it, so a row reading *matched a tag* would be guessing at exactly the moment the reader leaned
on it; saying it truthfully means widening §11.3's contract to per-term provenance, which is a larger
payload per flow on every listing to explain a match the reader can confirm by opening the flow.

**The text is compiled as an escaped literal, where `--grep` compiles the user's own expression.**
The box is a search field: someone typing `payments (v2)` is naming a flow, and an unescaped pattern
would either fail to compile or quietly match `payments v2` instead. A command line is where a
regular expression is worth offering and a sidebar box is not, and this is the whole of the
difference between the two hosts — 001 §13.2 keeps the extraction itself in one place for that
reason.

§4.5's scripts and §4.6's fixtures have no `meta:` to read and carry no terms, so they match on their
filename — which is what their row shows and what a `use:` or a `!file` names them by.

**The listing is filtered before it is grouped**, so what disappears is the whole listing of a thing
that did not match: a folder whose flows all went is not left behind as an empty row, and neither is
a `Libraries` label or a scope's group header. What survives is drawn **open**, overriding §4.1a's
stored fold — a search answered with a folder the reader must click is not an answer, and the play
button beside it would be counting flows nobody can see. The fold itself is not written to; it takes
effect again the moment the box is cleared, so a search does not cost the reader the tree they had
arranged.

**A search that matched nothing says so, and the box stays.** It is a different answer from a scope
that holds nothing, and the reader has just typed the thing that distinguishes them. The box outlives
its own results for a blunter reason: one that removed itself with the last row it matched would
leave a filter in force and no way to clear it.

**The filter is the section's own state rather than the slice's.** Nothing outside the section reads
it, and a filter is not a thing to restore — one carried by the snapshot would open the app on a
listing with flows missing and the box that explains it hidden under a section header nobody has
expanded yet. It sits above `SidebarSection`'s body, which unmounts when the section is collapsed, so
collapsing and reopening keeps what was typed.

**The play button runs every non-library flow the search is showing, in listing order, as one
suite** — through §11.3's `renderer:flow-run-suite`, the channel §10's rerun already uses. Libraries
are excluded because 001 §12.5 keeps them out of a glob run: running one means supplying its
`params:` first, which is a decision per invocation and not one a button over a list can make. §4.1
already lists them apart for that reason, so the button and the listing agree.

**Open drafts are saved before the suite starts.** The host reads each flow from its file, so an
edit still in a tab's draft — a skip set in 005 §6.8's pane, a changed step — would not be what the
suite runs. The suite writes the draft of each flow it is about to run first, as the tab's *Save &
run* does (§4.3); §10's rerun does the same for the flows it reruns. A draft the engine has not found
to parse is not written, by §4.3's auto-save rule: its flow runs from the file, and a toast names the
file. A write that fails stops the suite before it starts, and the toast gives the error.

A filtered set routinely spans a workspace and its collections, which is why the channel takes a
scope per flow (§11.3): each flow is run against its own, and the suite's directory belongs to the
first listed flow's — 001 §14.1's rule, where the first selected flow's scope owns the invocation's
directory. Listing order is therefore load-bearing rather than incidental: the scope that ends up
owning the record is the one at the top of the list the reader is looking at.

**Disabled with the reason as its tooltip when nothing runnable is showing, and absent while a suite
runs.** The button's tooltip is what it would do — `Run 4 flows` — or, when it would do nothing, why:
the two ways to have nothing runnable are undone by different gestures, clear the box or go and write
a flow, and a control that is merely dim answers neither. The count also covers the one state where
the header is visible and the listing it describes is not, which is a collapsed section.

It is **absent** rather than disabled while a suite runs, because §4.1's progress count and Cancel
are already the header's affordances for that suite: a second control over one suite directory is
either a duplicate of the stop beside it or an offer to start a second suite, which the runner has no
state for.

### 4.1c Creating a flow

**The section header's `+` writes the file.** A flow's opening document is short and is the part a
hand-edit gets wrong: the `version`, a `meta:` block whose one required key is the name the sidebar
will list, and an `apis:` entry per document the flow drives — each of which needs an alias every
step will type and a path resolved from the directory the file is about to sit in. None of that is
hard and all of it is looked up, which is the shape of thing a form should answer once. The `+`
opens it directly rather than through the header's menu (§4.1a): that control adds a flow and has
nothing else to do.

| Field | Writes |
|---|---|
| Flow Name | `meta.name` — required, because §4.1 lists the flow by it |
| File Name | the file itself; the `.flow.yml` extension is the form's, not the author's. Blank means the flow name in kebab-case |
| Flow Location | the directory it is written into — the workspace's `flows/` by default, or anywhere Browse leads |
| Description | `meta.description` |
| Tags | `meta.tags`, one comma-separated line — 001 §14.1's `--tags` selects on these |
| Library | `meta.library` — 001 §12.5's flag, which decides whether a glob run includes it |
| APIs | one `apis:` binding per selected document, aliased and written as a relative path |

§4.4's dialog is this same set once the flow exists, minus the specs and plus `meta.testId`, which
correlates a flow with a report (001 §14.8.1b) and has nothing to say at the moment one is created.
§4.7's `Duplicate` is this same *form*, over a flow that already exists.

**The name and the file name are separate fields, and one defaults from the other.** §4.1 lists a
flow by `meta.name`, which is prose — `Order fulfillment` — while the file it lives in is read in a
directory listing and named by `uses:` from other flows. Deriving one from the other is only ever
right by default, so it is exactly that: the file name fills from the name in kebab-case when the
name field is left, and only while it is still empty — so a file name the author typed is never
overwritten by a later edit to the name, and one they cleared fills again the next time the name is
left. That is one rule rather than two, and it is the same rule that decides the submitted value when
the field is left blank. Kebab-case because it is what the flows already on disk are named by, and
because it happens to drop every character the filename rules reject — a `meta.name` with a colon in
it still yields a usable file. Not lodash's `kebabCase`, which splits a letter from a digit: version
suffixes are everywhere here, and `auth-v-2` is not what anyone typing `Auth V2` meant.

**The filename rules are §4.4's rules, in one module.** A create that accepted a name a rename
rejects would be two rules where the filesystem has one, so both forms ask the same function and the
255-character limit is measured on the whole filename rather than on the part the author typed.

**The location defaults to the *workspace's* `flows/`, and browses anywhere.** The section shows
several scopes and its header belongs to none of them, so there is no collection for the default to
mean; Browse is how a collection-scoped flow is made, and a workspace with no path on record simply
opens the form with the field empty. The path is joined by main (§11.3's `renderer:flow-folder`)
because the renderer's `path` is a POSIX shim and this string is shown to the author before being
sent back to be written.

**The destination is not scope-checked, and the write refuses only a name already taken.** 001 §5.1
lets a flow live under any workspace or collection, and a form that refused a directory the app has
not opened would refuse the ordinary case of starting a scope. What the host does refuse is
overwriting: the file is written with `wx` rather than after an existence check, because the check
and the write are not one operation and the race it loses is precisely the one that destroys
somebody's flow.

**The API list is the sidebar's own** — the workspace's API Specs paired with the specs loaded in
the store, through upstream's `matchLoadedApiSpecs` — so the two surfaces cannot disagree about what
belongs to a workspace. It is a multi-select because 001 §6.2's whole reason for alias-qualifying a
reference is a flow that spans several APIs, and a scope with none says so rather than showing an
empty box.

**An alias is derived from the document's filename, not from its OpenAPI title.** The alias is typed
by hand in every step that uses it (`alias#operationId`, 001 §5.3), and a title is prose:
`Payments API v2 (beta)#createOrder` is not something anyone wants to write, or to type twice the
same way. Each spec's row shows the alias it would get, so it is read where it is chosen rather than
discovered after the file is written. Two filenames that slug alike take a `-2`, `-3` suffix, because
`apis:` is a mapping and the second binding would otherwise replace the first — silently, in a
document that still parses.

**Sources are written relative to the new file's own directory**, which is where 001 §6.2 resolves
them from — so a flow created in `flows/company/` and one created in `flows/` bind the same document
by different paths, and both keep binding it if the tree moves. The `./` prefix is cosmetic:
`path.resolve` treats a bare `payments.yml` identically, but a source that reads as a bare word
beside ones that read as paths invites being mistaken for a URL.

**No `steps:` key is written at all.** The app cannot guess a step, and a placeholder is one the
author has to delete before the flow does anything — a document claiming to describe a request
nobody asked for, where an absent `steps:` says exactly what is true: a flow nobody has written yet.
§4.3's editor is where a flow is written; this form exists for the part that is lookup rather than
authorship.

**The write is the whole of the action: nothing is dispatched.** The watcher is already watching that
directory (§4.1), so the new row arrives exactly as it would for a flow somebody created outside the
app — one path into the sidebar rather than two that can disagree.

### 4.1d Managing files

The section manages the files it lists. It makes a new folder, it moves a file into or out of a
folder, it shows a file or folder in the platform's file manager, and it marks the row of the active
tab.

**New Folder is on the menu of each folder row, each group label, and the `Libraries`, `Scripts` and
`Fixtures` labels.** A folder row makes the new folder inside itself. A group label makes it at the
top of that scope's `flows/`. The `Scripts` label makes it at the top of `flows/scripts/`, and the
`Fixtures` label at the top of `flows/fixtures/`. Without these labels, an entry can go only into a
folder that already exists.

The `Libraries` label also makes its folder at the top of `flows/`, because libraries and flows share
that directory. Thus the disk cannot show that an empty folder is for libraries. The slice keeps the
folders that the `Libraries` label made in this session (`state.flows.libraryFolders`), and the
sidebar draws such a folder, and the folders in it, under `Libraries` while it is empty. When a
library goes into it, the library places it there. After a restart, an empty folder of this kind
shows under the flows.

The menu items are in title case, as in every other sidebar menu. The label's capitals apply to its
name only: the menu renders inside the label, and it must not inherit the label's typography. The form checks the
name with upstream's own rule for a file or folder name. The host then refuses:

- a name that starts with `.`, or a name the watcher ignores (`node_modules`, `.git`);
- `scripts` or `fixtures` at the top of `flows/`, because §4.5 and §4.6 draw those directories as
  labels, not as folders;
- a name that is already on disk.

After the host makes the folder, the section opens the folder that holds it, so the new row is
visible.

**An empty folder is a row.** The watcher reports each directory under `flows/` on
`main:flow-folder-updated`, and `renderer:flow-list-folders` lists the directories that are already
on disk. These are not tree entries: every reader of `state.flows.flows` takes an entry as a file that
it can open, and a folder is not one. The slice keeps them in `state.flows.folders`. The sidebar
draws a folder from this list only when no listed file is under it. A folder that holds a file is
drawn where that file is. Thus a folder that holds only libraries does not also show as an empty
folder among the flows. An empty folder is drawn in the bucket that holds it: under `Scripts` in
`flows/scripts/`, under `Fixtures` in `flows/fixtures/`, and among the flows in all other places.
§4.1b's search removes empty folders, because an empty folder matches no search.

**A row moves by drag and drop.** Drop a row on a folder row to move the file into that folder. Drop
a row on its group label to move the file to the top of its own bucket. This is also how a file
leaves a folder. The rules are:

- **A move never changes what a file is.** A flow or a library moves only in `flows/`, and not into
  `flows/scripts/` or `flows/fixtures/`. A script moves only in `flows/scripts/`. A fixture moves only
  in `flows/fixtures/`. §4.5 and §4.6 make the directory the thing that lists a script or a fixture,
  so a move out of it would remove the file from the sidebar.
- **The connector file does not drag.** The engine finds it at one fixed path (§8.5).
- **A drop target shows only when the host will accept the drop.** The renderer applies the same
  rules before it asks the host, and the host applies them again.
- **The section refuses to move a flow that has unsaved YAML.** The host rewrites the moved flow's
  paths on disk, and the draft keeps the old paths. The next save would write them back, one folder
  wrong. A script or a fixture moves unchanged, so its draft moves with it, as §4.5's rename does.
- **The moved flow's own relative paths are rewritten.** 001 resolves every path in a flow from the
  flow's directory: `apis:` (§6.2), `functions.use:` (§8.6), `dataset:` and `bodyFile:` and `!file`
  (§7.4), and `uses:` (§12.2). The engine's `rebaseFlowPaths` rewrites each one so that it names the
  same file from the new directory. It does not change a URL, a `workspace:` path, an absolute path,
  or a path with `{{ }}` in it. The host renames the file first and then writes the new text. If the
  write fails, one file with the old paths stays, not two files and not zero files. A flow that does
  not parse is refused: its paths cannot be found.
- **Paths to the moved file are not rewritten**, for §4.5's reason. Another flow that `uses:` the
  moved flow, or that reads a moved fixture with `!file`, still names the old path. `bru flow
  validate` reports each one.
- **Open tabs follow the file** through `retargetFlowTabs`, as §4.4's rename does. The section then
  opens the folders that hold the file at its new path.

**Every row, folder, group label, and `Libraries`, `Scripts` or `Fixtures` label has a reveal item.** Its label is upstream's
`getRevealInFolderLabel()`, so it reads as the collection tree's does. It uses the fork's own
`renderer:flow-reveal`, not upstream's `renderer:show-in-folder`. The sidebar holds a folder's path
as POSIX text (§4.1a), and the main process resolves it to the platform's separators. The channel
refuses a path outside the scope's `flows/`.

**The row of the active tab is marked.** When the active tab is one of the fork's tab types — the run
view, the raw editor, or a script's, a fixture's or the connector file's editor — the row for that
file has upstream's "focused in tab" colour. When a flow tab becomes active, the section opens the
folders that hold its row. It does this one time for each activation. If the reader then closes one
of those folders, it stays closed until a different file becomes active.

**The rows are upstream's sidebar rows.** They use upstream's shared `sidebarRowStyles`: the row
height, and the hover, keyboard-focus and active-tab colours, as on the collection and API Spec rows.
A row's depth is drawn as the collection tree draws it: one 16 px block for each level, each with the
tree's guide line. A row directly in a bucket is one level in. Each row's menu is upstream's
`MenuDropdown` on an `ActionIcon` trigger with an 18 px `…`, which opens below the trigger in the
sidebar's dropdown container. Rows and folders take keyboard focus, and Enter or Space opens a row
or folds a folder. A key pressed in a row's menu belongs to the menu.

**Not in this section:** a folder does not drag, and a folder has no rename and no delete. A folder
move would rewrite every flow under it, and those flows can have open drafts of their own.

**This section adds no upstream file to §12.1's manifest.** The handlers are in the fork-owned
`bruno-electron/src/ipc/flow/files.js`, registered from `registerFlowIpc`. The drag and drop uses the
`react-dnd` provider that upstream already mounts at the app root.

### 4.2 The flow tab

One tab type, `flow`, keyed on the flow's pathname. It is an ordinary closable tab — the
non-closable set (`NON_CLOSABLE_TAB_TYPES`) is for workspace-level surfaces that always exist, and a
flow is a file.

**A flow tab still carries a `collectionUid`, because every tab in this app belongs to a
collection.** That is not a formality: `RequestTabs` renders the strip only for the active
collection, `addTab`'s pathname dedupe returns early without one, and the snapshot middleware groups
tabs by collection. A tab without a `collectionUid` is outside the model rather than merely unusual,
and the app errors when one is opened.

A collection-scoped flow uses its collection's uid. **A workspace-scoped flow uses the workspace's
scratch collection**, which is exactly how upstream's own `workspaceOverview` and
`workspaceEnvironments` tabs exist (`slices/workspaces/actions.js:668`) — so this borrows a
mechanism rather than inventing one.

**The borrowed collection is invisible.** It is a mechanism for holding the tab, not a statement
about where the flow lives, and left alone it surfaces twice: the strip groups tabs by collection, so
a workspace-scoped flow opens beside the workspace's permanent **Overview** and **Environments**
tabs; and the header renders the collection it is handed, so the same flow gets the *workspace's*
header and its switcher. So the strip groups by collection **and** by whether the tab is a flow — the
two never mix, in either direction — and a flow tab's header reads **API Flows** and carries no
switcher. There is nothing to switch: which flows exist is §4.1's question, and which one is open is
the strip's.

**It does carry the environment selector, at the end of the row where a collection's header keeps
it.** §7.2's control has to live somewhere, and this header is what stands in for the one that
normally holds it — so putting it anywhere else would ask someone to learn a second place for a
control they already use daily. It is the app's own selector, in its own two states: the colour of the
environment in force, and the dashed *No Environment* the app draws everywhere else for nothing
selected.

The name matches §4.1's sidebar section, which is titled *API Flows* rather than *Flows* for the same
reason API Specs is: the sidebar names features, and a bare noun reads as a folder.

**Flows are deliberately *not* in `nonReplaceableTabTypes`.** That list is singleton *per type*, so
adding `flow` would collapse every flow in a collection into a single tab. The dedupe a flow wants is
per pathname, which `addTab` already does once a `collectionUid` is present. Permanence — not being
replaced as a preview tab — comes from passing `preview: false` at the call site instead. Neither of
001 §13.4's two `tabs.js` lines is therefore needed, and that file leaves the manifest.

**Run state is keyed by flow path in the slice, not by tab.** Closing the tab of a running flow does
not cancel it, and reopening the flow reattaches to the run in progress. The alternative — tying a
run's lifetime to a piece of UI — makes an accidental ⌘W destroy a run that has already created
resources, and 001 §11.3 is explicit that cancellation runs cleanup under a grace window. A run
ending because a tab closed would skip that path entirely.

Cancellation is therefore always explicit, from the run control — or from quitting the app.

#### Quitting with a run in flight

**The app cancels the run through 001 §11.3's path rather than letting the engine die with the
process.** In-flight requests are aborted, steps declaring `status: [cancelled]` get their cleanup
within `config.cleanupGrace`, and the run is recorded `cancelled`.

A run in flight has a stronger claim on the quit path than an unsaved request does — an unsaved
request loses text the user can retype, while a killed run leaks whatever the flow created, on a real
API.

**It hangs off `app.on('before-quit')`, not off `main:start-quit-flow`.** This spec originally said
the latter, and that is wrong: `main:start-quit-flow` fires when quit is *initiated*, and
`providers/App/ConfirmAppClose/` lets the user dismiss the dialog and stay. Cancelling runs there
kills them for a quit that never happens — pressing ⌘Q and changing your mind would destroy the run
and stop the flow watcher.

`before-quit` is the right seam because `bruno-electron/src/index.js` already runs a guarded async
shutdown chain there — `closeAllWatchers()`, `ipc/mount.shutdown()`, `ipc/sqlite.shutdown()` — and
then `app.exit(0)`. The flow host joins it as a fourth sibling, so quit waits for cleanup the same
way it already waits for watcher teardown.

**The consequence is that the window closes before cleanup finishes, not after.** `before-quit` is
reached via `main:complete-quit-flow` → `mainWindow.destroy()` → `window-all-closed` → `app.quit()`,
so by the time the flow host runs there is no window left to hold open. Every substantive promise
above still holds — requests aborted, cleanup steps run, `summary.json` written — and only the
ordering of the window disappearing differs.

Holding the window until cleanup finished was considered and rejected. It needs `main:complete-quit-flow`
to await the fork, and `ipcMain.handle` permits exactly one handler per channel, so it means editing
an upstream handler rather than adding a line to a list. It would also freeze a visible window for up
to `cleanupGrace`, which reads as a hang precisely when the app is supposed to be closing. A capped
wait after the window is gone is the better trade, and the cap is a hang guard rather than a second
policy: 001 §11.3 already bounds cleanup, and `runFlow` resolves as soon as it is done.

The comparison that settles it is the CLI: Ctrl-C on `bru flow run` runs cleanup. An app that
skipped it would be strictly worse than the terminal at the one thing 001 §11.3 exists to guarantee.

**No run state is persisted across a restart.** The snapshot middleware deliberately excludes
request and response bodies, and `.bruno-runs/` already holds the whole run. On restart the flow tab
reopens through the ordinary tab-restore path and §10's selector shows the run — including the one
that was cancelled by the quit — read from disk like any other. Persisting results in the snapshot
would be a second store of data the captures own, and the two would drift.

The tab shows the **graph** (§5), with the run record (§8–§10) as a pane below it, so a step's
outcome is visible beside the node that produced it.

**The raw `.flow.yml` is a separate tab rather than a second view here** — §4.3. An earlier draft of
this section had a read-only Document view toggled in this tab's header, on the reasoning that source
and graph are two readings of one file. What that misses is that the source is also *editable*, and
an editable surface inside the run tab makes every one of the run tab's controls ambiguous: running a
flow means running the file, and the file is now something this tab can be ahead of. Separating them
keeps this tab about the flow as it exists and gives editing a place that can say what it is.

### 4.3 Editing the YAML

**A flow can be edited as raw YAML, and this is deliberately the non-standard way in.** A flow's own
surfaces are where a flow is meant to be built; this exists for the edit they do not cover, for
reading what a generated flow actually says, and for the fix that is faster to type than to click.
Everything about how it is reached and marked follows from that: it is not what you get by opening a
flow.

**It is reached from a menu on the flow's row**, right-aligned, revealed on hover — the same menu
shape upstream's own sidebar rows carry, holding one item, `Edit Yaml`. Hover-reveal rather than a
permanent control because the row already ends in §4.1's run mark, which is ambient status the menu
must not crowd out; the menu takes its space at all times and only becomes visible when the pointer
is on the row, so the mark never moves. An open menu stays visible wherever the pointer goes, because
reaching an item in a popover means leaving the row that opened it.

**Its tab is marked** — a pencil, and the file name in italic. A raw editor that looked like the run
view in the strip would be indistinguishable from one at a glance, and the two do different things to
the same file. It is a **distinct tab type** from §4.2's, keyed on the same path: upstream dedupes a
tab on pathname *and* type, so a flow's run view and its editor are two tabs of one file, each
reopening into itself, and neither displacing the other.

The view is split horizontally, dragged, with the **graph above** and the **editor below**:

| Half | Content |
|---|---|
| Top | §5's graph, the same component the run tab draws, without run state |
| Bottom | The file's text, in the app's own editor (`components/CodeEditor`) in YAML mode |

**The editor is the one §9's step pane uses**, not the API-spec panel's. That one hard-codes
`height: calc(100vh - 9rem)` on its CodeMirror because it is a full-page editor; inside a pane the
split has sized, it renders taller than the box showing it and therefore scrolls nothing — the lines
past the fold are unreachable rather than scrolled to. An editor placed in a dragged split has to
take its height from its container, which is what this one does.

**The editor's own parse knows §5.4's tags.** It asks the narrow question — is this a document at
all — and it asks it in the renderer, which cannot run the engine's parser (001 §13.1 makes it a Node
package). A plain YAML reader answers *no* for every flow using a `!file` fixture, and the answer
gates both the redraw and auto-save: the graph stops following a draft the CLI validates happily, and
the pane says the file is invalid. The renderer therefore carries the tag list, and nothing else about
the format.

**The graph redraws from the draft, before it is saved.** That is the reason the two halves are in
one view: the question being answered is "what did that edit do to the flow", and answering it from
the last saved version answers a different one. It is drawn from `describeFlow` given the draft text
(§11.1), never from a parse the renderer did itself — a graph the app derived on its own could differ
from the one the CLI executes, which is the disagreement §11.1 exists to rule out.

**It redraws when the draft is a YAML document, and holds when it is not.** Deliberately the narrow
test: a flow that parses but declares a step twice is invalid *as a flow* and still draws, with its
diagnostics on the nodes, exactly as §6 requires of the run view — being told what is wrong with a
flow is most of what this view is for. Text that does not parse has no document to describe at all,
and the view says so rather than blanking the graph, because a graph that vanished mid-keystroke
would take the reference point with it.

**Saving follows the app's own `autoSave` preference**, the setting that already governs every other
editable thing here — a feature with its own save behaviour is a second answer to a question the user
has already answered once. With it on, the draft is written after the configured interval, each
keystroke restarting the countdown; with it off, ⌘/Ctrl+S and a Save button beside the state. The
button appears only when auto-save is off: two controls answering "is this saved" would disagree the
moment one of them was mid-flight.

**Auto-save writes only a draft that parses.** The alternative — writing the buffer on a timer — puts
a half-typed line in a file the watcher is reporting, the run view is describing, and a run may be
about to execute, so a flow briefly becomes unrunnable because someone paused mid-word. A draft that
does not parse stays in the editor and says it is unsaved, which is true.

**The state is stated in words** — *Saved*, *Unsaved changes*, *Saving…*, or the error a save failed
with. This view writes to a file the rest of the app is watching, so what has and has not reached
disk is the one thing it must not be coy about.

**The draft belongs to the flow, not to the tab** — the same rule §4.2 applies to run state, for the
same reason: an unsaved edit discarded by a tab switch is the one kind of state loss no editor is
allowed.

**A Revert control beside the state puts the draft back to the text the session opened with**, and
asks before it does. It offers itself whenever the draft differs from that text, which is not the
same as being unsaved: with auto-save on the buffer reads *Saved* while the edits to discard are
still there. It restores the text into the draft and does not write the file, so the one path that
reaches disk is still the one that always did. [005](./005-api-flow-builder.md) §7.4 gives the
reasoning in full; it is the same control on every surface that edits one of these drafts, §4.5's and
§4.6's included.

**The run view keeps describing the file on disk while a run is open.** The editor's graph is the
draft's; §11.1's stored description, which a run would execute, is the file's. Folding the draft into
it would redraw a *run* from text no run can reach, and abandoning the edit would leave that drawing
behind, since only a watcher event clears the entry. Two descriptions of one flow is the honest shape:
they differ exactly while the editor is ahead of the file, and saving is what makes them agree —
through the watcher, which clears the stored description on the change the save causes. When no run
is open, the flow tab is where the draft is being made and draws the draft's description —
[005](./005-api-flow-builder.md) §7.1, which narrowed this rule from *always* to *while a run is
open* and gives the reason.

**The editor follows a file changed underneath it, and a dirty one never loses what was typed.** The
draft living in the store keyed by path is what lets it survive a tab switch, and it is also what
made the file's own changes invisible: nothing re-read a flow once it had been read, so an edit made
elsewhere — another tool, a branch switch — stayed hidden for the life of the session, reopening the
tab included, because the tab was never where the text lived. The watcher's `changeFile` re-reads it
instead, and what happens next is decided by what the editor has to lose:

- **A clean editor takes the file.** It has nothing to lose, and it is now showing what is on disk.
  It does not go back through its loading state to get there — Bruno's own save fires this same
  event, and flashing the pane on every save is not what following the file means.
- **A dirty editor keeps what was typed** and says the two have diverged — *"Unsaved changes — the
  file also changed on disk"*. Saving from there overwrites the file, which is exactly what the
  author may mean; choosing for them is what an editor must not do, and saying nothing is what makes
  the overwrite silent.
- **An editor with a save in flight is left alone**, and marked the same way. The write it is waiting
  on is the change being reported, and reading the file mid-flight answers with whichever of the two
  texts happened to land first.

Because the read is asynchronous, the decision is taken again when it returns: a keystroke landing
during the read would otherwise be overwritten by text that was already stale when it arrived.

`addFile` counts as a change for the same purpose: an editor that saves atomically writes a temporary
file and renames it over the original, which chokidar reports as an unlink followed by an add rather
than as a change, and ignoring it there would leave that whole class of editors unable to refresh at
all. Bruno's own save fires the same event as an external edit and the two are indistinguishable
here, which is why these cases are told apart by comparing the draft against what was last written
rather than by knowing who wrote.

**The diagnostics are marked in the editor's gutter**, in a fork-owned column left of the line
numbers — which is where §6's line anchors pay off: a diagnostic is read while looking at the text it
is about, rather than as an entry in a list that names a number. The mark carries the severity as its
colour and every code and message on that line in its tooltip. A line with more than one diagnostic
gets **one** mark — two would overlap in a gutter cell, and a line with two problems is still one
place to go and look — and it takes the louder severity, because severity is what decides whether the
run is blocked (§6). **Clicking a mark does exactly what §6's `line N` control does**, through the
same anchor: two paths to the same place that computed it separately would eventually disagree about
where a diagnostic is.

**A diagnostic naming another file is not marked.** Its line is a line in *that* file — a
`connectors.yml` entry (001 §8.5, §6) — and a gutter can only address the document it is drawn on, so
a mark at that number would put an authoritative statement on unrelated text. §6's list can at least
name the file it means; the gutter cannot say anything but *here*, so it says nothing.

The marks follow the engine rather than the keystroke: they are redrawn when a describe comes back
(§11.1), and in between CodeMirror carries each one along with the line it is attached to. Upstream's
`CodeEditor` owns the `gutters` option and rewrites it whole when it swaps editor profiles for a
long-line file, so the fork's column is re-asserted on every pass rather than only on mount — which
is what keeps this out of §12.1's manifest: the gutter is added to the instance, not to the
component.

### 4.4 Flow properties

**The two things that carry a flow's name are edited in one place.** §4.1 lists a flow by its
`meta.name`, which is prose, and the file it lives in is read in a directory listing and named by
`uses:` from other flows — §4.1c's create form asks for them separately for that reason. Once the flow
exists there is nowhere to change either: §4.3's editor reaches `meta:` and cannot rename a file at
all, and nothing else in the app touches a flow's filename.

**It is the second item on the same row menu**, beside `Edit Yaml`. The menu is where a per-flow
action goes (§4.3), and this is the second one; it costs no new affordance on the row and no upstream
edit, which is the saving that menu was put there for.

The dialog holds 001 §5.2's `meta:` block and the filename, and nothing else, except 001 §12.6's skip:

| Field | Writes |
|---|---|
| Flow Name | `meta.name` — required, because §4.1 lists the flow by it |
| File Name | the file, renamed in place; the `.flow.yml` extension is the form's, not the author's |
| Description | `meta.description` |
| Test ID | `meta.testId` — optional; a report carries it as `test_id` (001 §14.8.1b) |
| Tags | `meta.tags`, one comma-separated line — 001 §14.1's `--tags` selects on these |
| Library | `meta.library` — 001 §12.5's flag, which decides whether a glob run includes it |

**The skip is not here.** It is set on the *runs* tab of the flow's own settings (005 §6.8), and only
there, so it has one place in the app. A dialog save leaves `meta.skip:` as the file has it.

**A skip is decided by the suite, not by this tab.** The tab's Run control runs a skipped flow, so an
author can check whether the reason still holds; the tab's toolbar shows *Skipped in suite runs* and
the reason, so that run is not mistaken for what CI does with the file. A suite the app runs — §4.1b's
play button or §10's rerun — skips the flow as `bru flow run` does. Its strip chip (003 §4) reads
`skipped` with the reason as its tooltip, and §10's rerun leaves it out, because a rerun cannot change
its outcome.

**A cleared field is written as an absence.** `description: ''`, `tags: []`, `library: false` and an
unchecked Skip all mean to the engine what the missing key means, so clearing one deletes it. §4.1c's create form already
writes a new flow that way; the alternative makes edit-and-undo leave a file that no longer matches
the one it started as.

**Everything outside `meta:` survives the write.** A `.flow.yml` is committed and hand-edited (001
§5.1), so a dialog that reformatted the steps underneath would make every property edit an
unreviewable diff. The engine owns the write for the reason it owns `readFlowMeta` — 001 §5.1 buys
one parser and one serializer, and a host editing the block with a YAML library of its own would be
the second serializer that decision exists to avoid. One cosmetic exception, unavoidable in the
serializer: padding used to align a column of trailing comments collapses to a single space.

**The file does not move.** A flow's directory decides its scope (001 §5.1) — which environment tier
it resolves against, and whose auth it inherits — so a control that relocated it would change what
the flow *does* from a box labelled with what it is called. Moving a flow stays a filesystem
operation, and the sidebar re-reads it either way.

**A `uses:` reference is not rewritten**, and the dialog says so where the rename is typed. 001 §5.2
makes a flow's identity its path and states that renaming a file is just a rename; another flow
naming this one stops resolving, and `bru flow validate` is what reports it. Rewriting other files
from here would edit flows the author did not open, on a guess about which paths meant this one.

**It refuses to open over a raw editor with unsaved changes.** The dialog edits the text *on disk*; a
dirty editor means the disk is already behind what the author is looking at, and §4.3's auto-save
would then write the draft back over the properties they had just set, with nothing on either surface
saying it had happened. Saving or discarding first is a decision only the author can make, so it is
the one asked for — and because it is asked, a rename can never strand a draft.

**A rename retargets the flow's open tabs.** A tab is keyed on pathname and type (§4.3), so the
alternative is every tab of that flow addressing a file that is gone, and reopening the flow making a
second tab beside the dead one. Everything the flows slice holds about the flow — the run being
watched, the params typed into the run panel, the selected step — is keyed the same way and moves
with it: `unlinkFile` and `addFile` arrive as two unrelated facts, and folding them that way drops
state belonging to a file that never stopped existing.

The tabs are **closed and reopened** rather than edited in place, which costs a retargeted tab its
position in the strip. Editing them in place would mean a reducer in upstream's `tabs.js` — a merge
conflict re-paid at every upstream merge, for a strip position — and `closeTabs` and `addTab` already
do exactly this. §12.1's manifest is the reason that trade is worth naming.

**Closing a dirty raw editor asks first.** §4.3's draft lives in the flows slice, so closing its tab
does not lose it *within a session* — reopening the tab restores it — but nothing persists that
slice, and a quit after the close loses the edit silently. It is the only unsaved state in the app
upstream's tab strip cannot see, every other draft hanging off a collection item, so the fork
supplies both the prompt and the tab's unsaved marker. Upstream's `ConfirmRequestClose` shape
deliberately: a flow's editor is one more tab in the same strip, and a prompt that behaved
differently would read as a different kind of loss than the one three tabs along.


### 4.5 Scripts

001 §8.6 lets a flow draw functions from a raw `.js` file, and says nothing about where one lives —
so in practice they live wherever the author put them, and the only way to find out a flow has any is
to read its `functions:` block. **`flows/scripts/` is a conventional home for them, and the sidebar
lists what is in it.**

**The convention changes nothing about resolution.** A script is reached by `use:` and by nothing
else; putting a file in the folder does not make a flow see it. That is 001 §8.6's rule and this
section deliberately does not soften it — *"an output resolved from a file you did not know about is
a value with a provenance, while a function resolved from one is arbitrary code"*. The folder makes
helpers findable; `use:` still decides what a flow can call.

```
workspace/
  flows/
    connectors.yml
    checkout.flow.yml
    scripts/
      text.js               # listed under Scripts
      money/format.js       # nested, also listed
```

```yaml
# checkout.flow.yml — the folder saves nobody from writing this
functions:
  use:
    - ./scripts/text.js
```

**Only `.js`, and only under that directory.** A `.js` beside a flow is an ordinary `use:` target and
always was — 001 §8.6 takes any extension that is not `.yml` — and listing every one of them would
make the section a file browser rather than a place helpers are kept. The convention is what gives
the section a meaning to state. A `.yml` library document is not listed either, for the same reason
`flows/connectors.yml` is not: the directory names what is in it, and `.yml` files in the flows tree
are already three different things.

**A script row carries a menu holding one item, `Rename`.** §4.3's `Edit Yaml` and §4.4's properties
both act on a flow's `meta:`, and a `.js` file has none — so the menu is the row's, not a copy of the
flow's. What is left is the one thing about a script there is to change: what it is called. It is
listed by that filename, because the watcher reads nothing else out of it — a script declares no
name, and 001 §8.6 lists a raw `use:` file as the file it is precisely because nothing in the
toolchain parses JavaScript to find out what it declares.

**The rename stays inside `flows/scripts/`**, including the subdirectory the script was in. The
directory is what makes a `.js` a listed script at all, so a rename that moved it out would delete it
from the sidebar as a side effect of naming it. It refuses to land on a file already there, and it
retargets the script's open tab exactly as §4.4's rename does — through the same `flowPathRenamed`
and the same close-and-reopen, so an unsaved edit in the script's editor crosses with the file.

**Nothing follows the `use:` entries that named it**, and the dialog says so where the rename is
typed. 001 §8.6 resolves a script by the path the flow wrote, so every flow naming the old one stops
resolving — reported by `bru flow validate` as `unresolved-function-library`, before anything runs.
Rewriting other files from here would edit flows the author did not open, on a guess about which
paths meant this one; §4.4 makes the same call about a flow's own rename.

**Clicking one opens a third tab type**, `flow-script` — the app's editor in JavaScript mode, with
§4.3's editing session behind it: the text in the flows slice keyed by path, the same dirty
comparison, the same auto-save, the same close prompt, and the same divergence handling when the file
moves underneath it. What it does not have is the graph. A script is not a flow, has no `describeFlow`
to draw and no steps to draw it from, and half a view showing nothing would be answering a question
nobody asked of this file.

It costs **no upstream edit**, which is the registry earning its keep for the third time: every
upstream consumer reaches a fork tab through `FORK_TAB_TYPES` or `isForkTab`, so adding the type
wires it into the strip, the pane, the header and §4.4's close guard at once.

**Auto-save is gated on the file parsing**, the way §4.3's is gated on the YAML parsing, and the
stakes are higher here. A flow's YAML breaks that flow; a script is composed into the prelude of
*every* script position in *every* flow that names it (001 §8.6), so a half-typed line saved to disk
fails all of them at once with `script-error` naming whichever step happened to run first. An
explicit save still writes — the gate belongs to the timer, not to the author.

**One thing the folder makes tempting and `require` does not support.** Scripts run through the
host's `RunScript` port, which resolves `require` against the **collection or workspace root** — not
against the requiring file. So two scripts sitting side by side in `flows/scripts/` cannot require
each other by a relative path:

```js
require('./money/format')          // ✗ resolved from the scope root, not from scripts/
require('lodash')                  // ✓ bare names are unaffected
```

Composition between scripts is `use:`'s job, and `use:` *does* resolve relative to the file that
named it (001 §8.6) — a `.yml` library document listing several `.js` files is the shape that works.
Stated here because the folder invites the assumption that the other one would.

### 4.6 Fixtures

**`flows/fixtures/` is the conventional home for 001 §7.4's file sources**, and the section lists
what is in it under a `Fixtures` label, last — below the scripts, folded by §4.1a like every other
bucket.

Last for the reason the scripts are below the libraries: the list answers "what can I run here" from
the top down, and a fixture is the furthest thing from an answer to it — `!file`, `bodyFile` and
`dataset:` make one an *input* a flow reads, which neither runs nor is composed into anything that
does. They are listed for the reason scripts are: the path is written out in every flow that reads
one, and a corpus nobody can see is a corpus nobody reuses.

**The directory is the whole of the rule, and any extension counts.** §7.4 resolves an ordinary
relative path from the flow, so a fixture may live anywhere and it is the directory that makes one a
*listed* fixture — exactly as `flows/scripts/` makes a `.js` a listed helper. There is no extension
test to pair it with either: the corpus is JSON, YAML and CSV, plus bodies and attachments of
whatever type the operation under test takes, and a list of extensions would decide what counts as
data, which is the author's decision. A `.flow.yml` is the one exception, and it stays a flow
wherever it is filed rather than turning into opaque data because of where it was put.

**A fixture opens as editable text**, in `flow-fixture` — §4.5's pane, which serves both. The two
differ in what they are called, how the text is coloured, and whether a draft is checked before
auto-save; everything else is §4.3's editing session, and a second copy of the session, the save, the
auto-save gate and the divergence report would be four things kept in step by hand.

Highlighting comes from the extension the file was filed under, and is `text/plain` for anything not
recognised. That is the honest answer for a CSV or an extensionless file rather than a guess:
colouring one as a language it is not reads as a parse error on every line.

**A fixture has no validity gate**, where §4.5's script has one. That gate exists because a script
has one language and a half-typed line in it breaks every flow that names it at once; a corpus has no
single language, so there is no one question to ask of a draft. Gating only the files that happen to
be JSON would be a rule that applies by extension — surprising exactly when it fires, and no
protection at all the rest of the time. A fixture that does not parse fails the flows reading it at
start (§7.4), which names the file and is the report to act on.

**A file that is not text is refused rather than decoded.** The host reads the bytes and calls it
binary on a NUL in the first 8 KiB — `git`'s own heuristic — and the pane reports the refusal the way
it reports any file it could not read. The corpus holds whatever the operations under test take, and
§7.4's own example attaches a `.pdf`: opening one as UTF-8 would fill the editor with replacement
characters, and the next auto-save would write them back over the file with nothing on screen having
said so. Content decides it rather than an extension list, which would be wrong for exactly the
unfamiliar types a fixture corpus collects.

**The row carries no menu.** Neither of §4.3's items means anything for a data file — there is no
`meta:` and no YAML to edit it as — and §4.5's rename does not either: a fixture is named by the path
written into every flow that reads it, and nothing here rewrites those.

**A `.js` under `flows/fixtures/` is a fixture, not a stray script.** The host tests the fixtures
directory before the extension for that reason; the two directories are disjoint, so nothing else
changes hands. It is data a flow reads, and `use:` picks up nothing implicitly (001 §8.6) — putting a
file in either folder does not make a flow see it.

### 4.6a The connector file

**`flows/connectors.yml` (001 §8.5) is a row**, listed with the libraries and opened as plain YAML.

It is the only listed file that is not a flow, a script or a fixture, and until it was listed the
only way to edit it was outside the app — which is a poor place to leave a file that decides what
every flow in the scope extracts, which host each binding calls and which credential it carries. The
sidebar shows a scope's flows; a file with that much say over them belongs where they are.

**With the libraries**, because it answers their question: these are the parts the scope's flows are
built from rather than things to run. A label of its own, over a section holding exactly one file and
only in the scopes that have one, would be a heading per item — which §4.1 already declines for the
flows themselves. A scope with a connector file and no library flows therefore shows a `Libraries`
section holding just it, which reads correctly.

**Opened as plain YAML, not through §4.3's pane.** That one describes its draft as a flow and draws
the graph beside it; a connector file is neither. It shares §4.5's and §4.6's editor instead — the
same session, the same save state, no graph — with no validity gate, because `bru flow validate` and
the sidebar's own diagnostics already read this file as part of every flow in the scope, and report a
half-typed line against the flows it actually breaks.

**No menu, and no rename.** There is no `meta:` to edit, and the engine finds this file by its exact
path — a renamed one is a file the run no longer reads.

**Exactly `<scope>/flows/connectors.yml`.** A `connectors.yml` deeper down is not the file the engine
reads, and stays what it was: an unlisted dependency that re-describes the open flows when it changes.

**It goes out on both of §6's channels.** It is the one listed file that is also a dependency of every
flow in the scope, so an edit draws the row *and* re-describes what is open. Either alone is a bug:
without the row it is uneditable in the app, and without the dependency every open flow keeps
reporting the outputs and bindings the old file gave it.

### 4.7 Duplicating a flow

**A flow's row menu carries `Duplicate`**, which opens §4.1c's create form over the flow that was
clicked and writes a copy of its document under a new name.

**The copy is the source's own text with `meta:` replaced**, rather than a document rebuilt from the
form. `writeFlowProperties` — §4.4's writer — preserves every node it does not touch, so the steps,
the `apis:` bindings, the comments, the anchors, the blank lines and §5.4's `!file` tags all arrive
exactly as they were written. That is the difference between a duplicate the author can diff against
its original and one they have to re-read. It is also the whole reason to duplicate rather than
create: the four fields `meta:` holds are the cheap part.

**It is the create form, not a dialog of its own.** Duplicating asks for exactly what a duplicate
needs decided — the four `meta:` fields, and where the copy goes — and every one is a field already
on that form; a second dialog would be this one with a different title. It opens on the source's own
`meta:`, read from disk with §4.4's read, with the name suffixed `copy` and the file name
`<kebab>-copy`. `copy` on the end rather than `copy of` in front, so a duplicate sorts beside its
original in a list §4.1 orders by name. The form has no Test ID or Skip field, so a copy carries
neither: it is a new flow, with no case of its own yet and no reason to be skipped. The location offered is the source flow's own directory, and
Browse still leads anywhere.

**The API spec list is replaced by a line naming what is carried over.** A duplicate binds what its
source binds, so there is nothing to choose. The list is not shown disabled either: it can only ever
check the specs open in *this* workspace, so a source binding a URL or a document nobody has opened
would be missing from a list the author would read as complete — and rebuilding `apis:` from that
list would then delete the binding.

**It refuses to open over unsaved YAML**, for §4.4's reason sharpened. The properties dialog would
have written a draft back over the author's edits; this reads a document the author is looking at a
different version of, and produces a duplicate silently missing the last ten minutes of work — in a
file they would go on to edit as though it had them.

**Only flows carry it.** §4.5's scripts and §4.6's fixtures have no `meta:` to rewrite, so a
duplicate of one is a file copy with a new name and nothing this form asks about; the row menus there
stay as they are.

The source is scope-checked like every read, and the destination is not, like every create — the form
offers the source's directory and lets the author browse anywhere, exactly as §4.1c's does. The write
uses the same `wx` flag, so a duplicate never overwrites a flow that is already there.


## 5. The graph

### 5.1 What is drawn

A node per step, rendered as inline SVG in fork code. Nodes are laid out in ranks; edges connect
them; both come from `describeFlow` (§11), so nothing about 001's semantics is recomputed here.

At rest a node carries the step's `id`, its `name` when it has one, and the resolved operation as
method and path — `POST /payments`, not `payments-api#createPayment`. The reference is what the file
says; the method and path are what the step *does*, and resolving them is the whole point of having
an engine describe the flow rather than reading the YAML.

**A node's text wraps inside its box, and is laid out as HTML for that reason.** SVG `<text>` does not
wrap — not by any attribute — so a step id or a path longer than the box ran out of it and across
whatever it met, and the longest names are the ones most worth reading. The text is therefore drawn
through a `foreignObject`, where CSS wraps it, including mid-word when a single token is wider than
the box: an unspaced step id has no break opportunity to take, and a rule that only breaks *between*
words leaves it overflowing exactly as before. The box is sized for a name over two lines and an
operation over two; past that the text is clipped by the box rather than escaping it, which keeps a
graph readable when one step is named like a sentence.

**The markers sit on a footer bar along the bottom of the box**, shown only when the step carries the
thing they mark:

| Marker | Means | 001 |
|---|---|---|
| `when` | The step is conditional | §9.3 |
| `↻ n` | Retry with `maxAttempts: n` | §11.1 |
| `uses` | A sub-flow (`uses:`) | §12 |
| `!` | `failOnStatusCode: false` — a negative test | §10.3 |
| `⌸` | Reads or writes a shared slot | §9.1 |
| `⧉` | At least one of the step's outputs came from a connector file, not from the step | §8.5 |

The negative-test marker exists because a step that passes on a 403 is otherwise indistinguishable
from one that passes on a 200, and mistaking the first for the second is how a broken authorization
check reads as green.

**The connector marker is 001 §8.5's locality cost, answered on the surface an author is looking
at.** §8.5 lets a connector file declare an operation's outputs once for every flow that targets it,
and names the price: the step's available outputs are no longer visible by reading the step. A reader
of the graph is one step further away again — `paymentId` is drawn leaving a box whose own `outputs:`
block does not mention it. `bru flow validate` answers this by printing each output's origin (001
§14.3); this is the same answer, drawn. **Its hover names the outputs and the layer each came from** —
`paymentId, state from the collection connector file` — in 001 §8.5's resolution order, workspace
before collection. Which file goes in the tooltip rather than into the glyph because a step can
inherit from both layers at once, and a mark per origin would be two marks on the busiest line of the
box saying one thing. `FlowNode.outputOrigins` (§11.1) is what carries it.

**A marker that names a key spells the key.** `when` and `uses` are words because that is what the
file says and what an author greps for; a symbol would have to be learned from a tooltip and then
re-learned by the next reader. The sub-flow marker was `⊂` — the subset sign, borrowed for a
relationship nobody draws that way — and there is no conventional glyph for *this step is another
flow*, so the key that declares it is the most recognisable mark available. The remaining three are
symbols because they mark a *property* rather than a key a reader would search for: a retry count
that must carry its number, and two one-character flags.

**001 §8.7's `pre:` is marked with a strip down the box's left edge, not with a footer marker.** It
earns a mark for the reason the negative-test flag does — it changes what the step *sends*, and
nothing else on the box says so — but it is marked differently because it is read differently. A
footer marker answers "what does this step have" once you are already looking at the step; a strip
answers "where in this flow is a value built" across the whole graph at once, which is the question
someone hunting for where a signature is assembled is actually asking. The footer is also already the
busiest part of the box, and this is the seventh thing that wanted to live there.

The strip is purple because every other hue on the graph already means an outcome — green passed,
yellow running, danger and warning failed — and a coloured strip in any of them would read as a
status the step does not have. Selection uses purple as a *stroke*, and this is a fill.

Its values are step-local, so they are not outputs and the node's `outputs` list is not where they
belong: that list is what other steps can read, and these are readable by nobody. `FlowNode` carries
them as their own list. A `pre` value promoted with `from: pre` appears in **both** — once as a
computed value and once as a declared output, which is what it is.

They were drawn over the box's top-right corner, which is where the step's *name* is — and the names
worth reading are the long ones. A bar of their own gives them a fixed place to be looked for, room
for the next marker this spec adds, and room beside them for the one thing the box never said.

**That thing is the binding: on a flow that binds more than one API, the footer is tinted in that
binding's colour — the band, and nothing else.** The bar's own divider stays neutral. It carried the
colour at full strength for a while and was the loudest thing on a graph of eighteen boxes: one quiet
statement per box reads as a distinction, and the same colour twice per box reads as decoration. 001 §6 lets a flow drive several services — `seed-verified-company` drives a
backend and a test harness — and which of them a step calls decides what a failure means and who
owns it. It was nowhere on the drawing: the operation line says `POST /companies/{pk}` whichever
service that is. Colour is what makes the *shape* of it legible, and the shape is the point: this
stretch is all one service, and then it is not.

**The colour alone, with the key and the bar's hover behind it.** The alias was drawn on the bar
beside the markers and is not any more: on a graph where every box carries one, the label is a word
repeated eighteen times to say what two colours already said, and the box's own scarce line is worth
more than the redundancy. The alias is on the legend and on the bar's hover, so it stays one glance
away without being on screen eighteen times.

**A colour the flow declares wins** (001 §6.2). Assignment is a default, and a default that overrode
the file would be the tool arguing with its author; a team that recognises a service by a colour
elsewhere gets to keep it here. It applies to a single-binding flow too, where the automatic rule
assigns nothing: having said which colour, the author has said there is one.

The rest are assigned in file order from a fixed list, and it **never cycles** — past it a binding
takes no colour rather than a second one's, since two services sharing a colour is worse than one
having none. A slot matching a colour the file already declared is skipped, so a declaration and an
assignment made around it cannot collide. Its first three slots are validated for every pair against both the light and the dark
surface, which is the range that matters: a flow driving four or more services is not one this spec
has seen. The run's own colours (§8.2 — green, red, yellow) are not in play at all: a binding painted
in one of them would report an outcome.

**A key sits over the graph**, top right, outside the scrolling box, titled `API` — and with the
alias off the bar it is the drawing's only statement of which colour is which service. §5.2's drawing is
far wider than its box, so a key drawn *into* the picture is off-screen for every rank but the first —
which is the state a legend exists to prevent.

**A flow binding one API is keyed too, with no colour beside it.** The colour is what is conditional,
not the key: there is nothing for one tint to distinguish, but *which* service a flow drives is a
question every one of these graphs is asked and none of them answers — the operation line is a path,
and a path names no host. The row carries no swatch in that case, and none for a binding past the
palette either: a chip in the key that no bar on the drawing wears is a colour the reader goes
looking for. The `API` title is what keeps a lone alias from reading as a caption on the flow.

The bindings are read off the drawn nodes rather than from the flow's `apis:` block, so a binding
declared and never called takes neither a colour nor a legend row for a service no box belongs to.
That is the read-only legend's rule. The editable one lists what the file declares, because a
binding is added *on* the legend and would otherwise vanish as it was written —
[005](./005-api-flow-builder.md) §5.5.

### 5.2 Layout

**Ranks by longest path from a root, computed by the engine; order within a rank chosen to minimise
crossings; edges routed around the steps they pass.**

Longest-path ranking places a step after every one of its dependencies, which is the property that
makes the drawing readable as execution order. **The ranks stay the engine's** (§11.1): the layout
requires each edge to span `rank(to) - rank(from)` layers, which makes 001's assignment the only
tight solution and keeps a layout engine from re-deriving one of its own. That is not a formality —
dagre's own `longest-path` ranker measures to a *sink*, which slides a short branch rightward until
it abuts the join it feeds and draws a different graph from the one the CLI executes.

Order *within* a rank is whatever crosses least. It was file order, on the argument that file order
is stable and inspectable where anything derived from the run (completion time, duration) would
redraw the graph differently on a loaded machine than on an idle one. **That argument survives
intact and its conclusion does not**: a crossing-minimised order is derived from the description,
not from the run, so the property that matters — the same file draws the same graph, every run, on
any machine (002-C U1.10) — still holds. What is given up is that the first-declared of two siblings
is the upper one, which buys the drawing far more than it costs: on `seed-verified-company` it is the
difference between a readable branch and two chains woven through each other.

**Edges are routed, not drawn straight.** An edge is a polyline through the free lanes between ranks,
with its corners rounded, and both ends attached along the vertical borders of the boxes they join —
so an edge spanning six ranks travels above or below the five steps between rather than through them,
two edges between the same pair stay two visible lines, and eleven edges out of one step leave at
eleven heights rather than from one point. This is the single largest thing wrong with a hand-rolled
graph and the reason §13's rejection was revisited: measured on `seed-verified-company` (18 steps),
the straight-bezier version put 40 of its 63 edges through a box they did not connect, 174 crossings
in total; routing takes both to zero.

A hidden data edge is still laid out (§5.3): a toggle is a view of one drawing rather than a second
drawing, and a graph that re-laid itself around what is currently ticked would move every box under
the reader's cursor.

**Ranks advance left to right; steps sharing a rank stack downward.** A step box carries a name, an
operation and a status line, so it is three times wider than it is tall. Spending the rank axis on
the *short* dimension is spending the one that is scarce: a twelve-step flow becomes twelve stacked
boxes with 220px of empty margin either side, and a long flow — the case where you most want to see
where a step sits — runs off the bottom of the tab. Along the wide axis the same flow fits in a
strip the pane can scroll sideways. That axis is also the one §9's inspector takes its width from,
which is the pressure behind the scale below and the control that puts the inspector away (§9).

It also matches the direction the thing being drawn runs. A request flows left to right in every
sequence diagram anyone reading this has seen, and branch-and-rejoin reads as a widening and a
narrowing rather than as an indent.

**The linear case degenerates to a single row, by construction.** A flow with no explicit `depends`
has one step per rank, so it renders as a left-to-right chain — which is what 001 §9.1's
implicit-sequence rule is for. Branching is visible precisely because it is the exception: a rank
with two steps is the only thing that ever uses the vertical axis.

A rank narrower than the widest one is **centred** against it, so a branch reads as spreading from
the step before it rather than hanging off its top edge — as is a step against the steps it joins,
which is what makes a fork and its rejoin symmetrical.

Flows are tens of steps; the graph is drawn at its own size and scrolls inside its box, in both
directions. It is deliberately never scaled to fit *on its own* — a twelve-step flow shrunk to the
tab's width is unreadable, and a graph you cannot read is worse than one you have to scroll. The
failure being avoided is a graph that arrives already illegible, so every flow opens at 100%.

**The reader can change the scale; the tab never does.** A group of controls over the bottom right of
the drawing steps the scale between 25% and 200%, names the current one, and returns to 100% when
that name is clicked. Ctrl or ⌘ with the wheel — which is also how a trackpad pinch arrives — zooms
about the pointer, so the step under it stays under it; a plain wheel is still a scroll. *Fit* scales
the whole drawing into the box and **never past 100%**: a flow smaller than its box is left at its
own size rather than blown up to fill it. The scale belongs to the open tab and is not remembered —
one carried over from a long flow would open a short one as a thumbnail.

**The same four actions have keys, pressed on the canvas**: `+` or `=` in, `-` out, `0` for 100%,
`1` for fit. They are bare keys on purpose. With ⌘ or Ctrl, `+`, `-` and `0` are the app's own zoom,
which scales the whole window; the canvas leaves those alone, and a key typed into the find box or
any other field is that field's.

**Dragging empty canvas pans it.** A press on empty canvas already means *clear the selection*
([005](./005-api-flow-builder.md) §6.8), so the two are told apart by distance: a press that
travels under 4 screen pixels before release is the click it always was, and one that travels
further scrolls the box against the pointer and is **not** also a click — the selection survives a
pan. The threshold is in screen pixels, not the drawing's units, because it is about the hand and
the hand does not change with the scale. A drag that starts on a step, an edge or a control is that
thing's.

Scaling is the drawing's size and nothing else. It is one SVG with a viewBox, so no step moves
relative to another, and everything that reads the drawing off the screen — the follow below, the
builder's pointer mapping ([005](./005-api-flow-builder.md) §5.4) — measures rendered boxes and
follows the scale without knowing there is one. The box the drawing scrolls in is still the pan.

**A map of the whole flow appears once the drawing overflows its box**, above those controls: a mark
per step, the selected one in the accent colour, and a window over the part on screen. Clicking or
dragging on it moves the view there. A flow that fits has nothing off screen to find, so it has no
map — one would cover a corner of the canvas to say so.

**A step is found by what it is called.** A control over the top left of the drawing, and Ctrl or ⌘
with F, open a find box. A query matches a step's id, its name, its operation — method, path and
API — and the library a `uses:` step names; every word must be found, in any order, so `post order`
finds `POST /orders`. While the query names steps the rest recede as §5.3's unfocused steps do, and
the box says how many there are. Enter selects the next match and Shift with Enter the one before,
and the view goes to it; Escape closes the box and the drawing is whole again. A query that names
nothing dims nothing — a typo must not grey out the whole drawing.

**The arrow keys move the selection, from the drawing.** Left and right follow the flow: to a step
this one's edges come from or go to, the nearest when there are several, and to the nearest step of
the next column when it has none that way, so a step nothing depends on is not a dead end. Up and
down move within a column, the one direction edges never run. With nothing selected any of them
selects the first step. **Enter moves the keyboard into §9's pane** on the selected step, from where
Tab reaches its controls. The keys answer only while the drawing itself has the focus — a field, the
find box and the controls over the canvas keep theirs.

**The view follows the step in flight, while nothing is selected.** Scrolling rather than scaling is
what keeps a long flow legible, and its cost is that the run walks off the right edge of the box:
§8.2's halo answers *which* step is executing and says nothing at all to a reader looking at a part
of the drawing the run has already left. So the graph scrolls itself to the running step — by the
minimum that brings it inside the box rather than by centring it, so consecutive ranks nudge the view
along instead of swinging the whole drawing on every `step:start`, and so a node already in view does
not move it at all. Selecting a step (§9) ends the follow for as long as the selection stands: the
pane below is reading that step's response, and a view that slid away from it would be moving the
drawing out from under the thing it is explaining. Under `concurrency > 1` (§8.3) the earliest node
in the layout is followed and held until it leaves the in-flight set: a view that re-chose on every
event would swing between branches on events that say nothing about where to look, and a poll's
attempts would each move it again.

### 5.3 Edges

Five kinds, and the distinctions are load-bearing rather than decorative:

| Edge | Drawn | Why it is distinct |
|---|---|---|
| **Implicit sequence** | Solid, muted | It is not in the file. Drawing it identically to a declared edge hides the one thing about 001 §9.1 that surprises authors. |
| **Explicit `depends`** | Solid | Declared structure. |
| **Status-conditioned** | Solid, labeled with the status set | `[failed]` on the edge into a fallback branch is the difference between a branch that runs and one that never does. Unlabeled means the default `[success]`.. An entry that narrows `skipped` (001 §9.1's `skipReason:`) names the reasons in the label — `[success, skipped (condition-false)]` — since any skip and one kind of skip are different conditions |
| **Data (connector)** | Dashed, labeled with the output name — `✗` on it when the run produced no value | 001 §8.1's declared outputs — the feature's core claim is that data paths are named and drawable. This is where that is cashed. |
| **Shared slot** | Dashed, to and from a slot glyph in a lane below the graph — **drawn on demand**, see below | 001 §9.1's slots deliberately do not name a producer, so they cannot be drawn as a step-to-step edge without asserting a relationship the format denies. |

**These five are drawing treatments, not five values of `FlowEdge.kind`** (§11.1). Three of them —
implicit sequence, explicit `depends`, status-conditioned — are the `'sequence'` and `'depends'`
kinds, with the third distinguished by a non-empty `status` rather than by its own kind; the shared
slot is two kinds, `'slot-write'` and `'slot-read'`, because a slot edge has a direction and no
opposite endpoint. A renderer switching on `kind` alone draws a status-conditioned edge as an
ordinary one, which is precisely the mistake U1.3 exists to catch.

An `any` join (001 §9.1) is marked at the receiving node, because `all` and `any` differ in whether
the step runs at all and the incoming edges look identical otherwise.

**Where several edges join one pair of steps, their labels stack.** 001 §8.1 draws a connector per
output, so a step consuming two of a producer's values is joined to it twice. Routing gives each its
own lane where there is room for one (§5.2) and the same lane where there is not — labels placed
identically then land on top of each other and read as one illegible word rather than as two values. They stack away from the path rather than spreading along
it: the path is short, shared and shrinks with the layout, so labels distributed along one drift over
the nodes at either end and collide again on the next flow. Each stays its own label, with its own
mark and its own hover.

**A label is centred on its edge and cut to the corridor between the two ranks.** Laid out from the
midpoint and running rightward, a label spent only half the corridor and every character past that
half was drawn inside the box the edge points at — at the label's size, from about the seventh, which
`accountId` alone is past. Centring spends the corridor from both ends, and a name longer than the
whole of it is elided rather than allowed to reach a box; the full name is on the edge's own hover,
which is already where the value it carried is read.

**The midpoint is halfway along the route by length**, not the route's middle waypoint. On a route
with one bend the middle waypoint is the bend, which sits against the box at one end; halfway along
the line is in the corridor whatever the route's shape. [005](./005-api-flow-builder.md) §5.1's `+`
and §5.4's remove control stand on the same point.

**The focused step's labels are written out whole.** One step's edges have room for whole names; the
whole drawing at once does not. So while a step is under the pointer or selected, each elided label
on an edge touching it is drawn in full — over the boxes rather than with its edge, because a whole
name is wider than the corridor and the boxes at either end would otherwise be drawn across it. With
nothing focused every label is at the width its corridor allows, and nothing is hidden: a default
view that dropped labels would stop saying which edges carry a value at all.

**Data edges are toggleable and on by default.** On a flow where most steps consume the previous
one's output, control and data edges are largely parallel and the drawing is quieter with data
hidden; on a flow with real fan-out they are the interesting half. Neither default is right for both,
so it is a control rather than a decision.

**Slot edges are a layer of their own, and it is off by default.** This is the one default on that
toolbar that is not a preference. A slot is read by every step that references it, and an
`authProfiles` entry interpolating `{{shared.userAuthToken}}` makes *every authenticated step* a
reader — on `seed-verified-company` that is one slot with 14 participants, and slot edges are 34 of
the flow's 63 edges. Drawn together they are a line from almost every box on the drawing to one
glyph, which says less than drawing none of them: the measurement that prompted this was 155 of 174
box-crossings coming from that layer alone. What the graph keeps unconditionally is §5.1's `⌸` marker
— *this step shares state* — and what the layer adds is *which values, with whom*.

**A slot's glyph sits in a lane below the ranks, and no two glyphs share a spot.** The lane is walked
left to right in barycentre order with each glyph placed past the end of the last, and every glyph
carries its slot's name and, on hover, its writers and readers. The first version centred each glyph
on the span of its participants and drew them all on one line, which for four slots spanning the same
flow put four glyphs at one coordinate — one square where four should be. A glyph is placed under the
middle of the steps that use it because that is the only positional information a slot has: it says
where on the drawing this value is being passed around.

**Focusing a step draws that step's slots whatever the toggle says**, and only that step's own edges.
Hovering a node focuses it; failing that, the step §9's pane is reading is focused. The glyph names
the other participants, so nothing is hidden — answering *what does this step share* with fourteen
lines answers a question nobody asked.

**Everything not touching the focused step recedes rather than disappearing.** With sixty edges on a
drawing, "how much is going on" is answered and "which of these is mine" is not; dimming answers the
second without giving up the first, which is why the rest fades instead of being removed. Both ends
of a lit edge stay lit — a line into a faded box says a value went somewhere and not where — and a
line fades further than a box, because a box that faded as far would take its step's name with it and
the reader would lose their place. The lane grows the drawing downward as slots appear, so no step
ever moves in response to what is being looked at.

**While a run is on the graph, a data edge names the value that travelled along it on hover.** The
edge and its label say a value moved and what it was called; which value it *was* is otherwise only in
§9's pane, behind selecting the producing step and opening a tab — a long way round for the question
reading a graph is mostly made of. It is a hover rather than a second label because an output is a
response fragment, not a word: a value long enough to need a viewer is cut, and §9 is where it gets
read in full. Nothing is claimed before the producing step ends.

**A data edge whose value never arrived is marked `✗` beside its label, and names the reference on
hover.** The edge is where this belongs: 001 §11.2 reports the *consumer* as `unresolved-dependency`
and 001 §8.1 makes the absent key on the *producer* the definition of "not produced", so the failure
is a property of the path between them and of neither node alone — which is why §8.2's red run can
otherwise draw nothing but green and grey nodes. The hover text is the consumer's own message (001
§14.6), shown verbatim rather than reworded here, so the graph, the node and §9's pane cannot end up
saying three different things about one missing value.

**The mark follows the run, not the file.** The consumer's reason says which step's references went
unproduced and the producer's recorded outputs say which one of them is missing — both reported by the
engine — so a step referencing two values and failing on one marks one edge. A renderer that inferred
"missing" from the graph alone would be deciding what a flow means, which §11 puts out of bounds.

**An undeclared dependency is drawn as a data edge in a warning style.** 001 §8.3 permits raw
`steps.<id>.body` access and has `validateFlow` report it as an undeclared-dependency warning.
Rendering it — rather than omitting it, which would make the graph claim a data path that exists in
the file does not exist — is what makes 001 §8.3's "declared outputs are drawn as edges" enforceable
by something the author looks at.

### 5.4 Sub-flows

A `uses:` step is one node, collapsed, marked `uses`. Expanding it draws the sub-flow's own graph inline
after it — its own block of ranks, continuing rightward — with its steps under their namespaced ids
(`auth/login`, per 001 §13.2 and §14.5).

Collapsed is the default because 001 §12 makes a sub-flow opaque by contract: the parent declares
`with:` and consumes `exports:`, and cannot reference internal step ids. A view that expanded by
default would show the caller structure it is specified not to depend on. Expansion exists because
when a sub-flow fails, its internals are exactly what you need.

**The selected container says how to open it** — `double click to expand`, in italic under the box,
left-aligned with it. Expansion is the only gesture this drawing has that nothing on it announces,
and a collapsed container is at its least obvious exactly when it is the step that failed. It is
written under the *selected* node only: on every container at once it is one more label per box,
competing with the sub-flow path each already carries, and the reader who selected one is the reader
asking what it holds. It goes once the internals are drawn, since the same gesture then collapses
them. §9 makes the same offer from the step pane, where a `uses:` step has nothing of its own to show.

**An open sub-flow stands on a band of its own colour, and its container wears that colour as a
ring.** Expanded, its steps are just more boxes in the same picture, and nothing said where the
caller stopped and the sub-flow began — with two open at once, nothing said which steps came out of
which `uses:`. The band is that boundary, the ring is the tie back to the step that drew it, and one
colour is what makes them a single statement rather than two.

The ring is drawn *outside* the box rather than on it. The box's own border is how §8.2 says passed,
failed or in flight, and a step outlined to group it would have stopped saying what happened to it —
on the one node whose failure is a failure somewhere else.

The colour is neither a status nor an API's: §8.2 owns green, red and yellow, and §5.1 spends blue,
orange and green on the bindings whose bars sit inside these very boxes. It is fixed by the
container's place among the flow's `uses:` steps rather than by the order they were opened in, so
collapsing one sub-flow never recolours another. Past the palette a band takes a neutral outline
instead of a second container's colour — §5.1's rule, for §5.1's reason: two regions in one colour
is worse than one with none, because the reader cannot tell and has no reason to doubt.

### 5.5 Stages

A flow that declares `stages:` (001 §5.5) is drawn with a **vertical rule down the gap before each
stage's first column, and the stage's name in a strip above the drawing**, tracked out and
upper-case so it reads as a heading over the graph rather than as one more label on it. The rule is
dashed and faint: it is the only line here that is not a relationship between two steps, and one
drawn at edge strength would be read as one.

**The names are the whole feature.** A graph of eighteen boxes reads as one undifferentiated run of
work, and which part of it is setting up, exercising the thing under test, or cleaning up is a
distinction the file has always had and the drawing has never shown. It changes nothing else: no
node moves, no colour changes, and a flow with the block deleted draws identically.

**A boundary at the first column gets its name and no line.** A rule down the left edge separates
the stage from nothing, and it is the first thing clipped when the drawing scrolls (§5.2). The name
still appears, because the region needs one.

**The rule stops at the foot of the boxes.** The slot lane below is a layer over the whole graph
(§5.3) rather than a rank of it, and 001 §9.1 gives a slot no position in the sequence to be
divided by.

**Which boundaries can be drawn at all is 001 §5.5's decision, not this view's.** A stage covers a
run of the step list, and that only draws as a vertical line when everything above it also runs
before it — the common exception being a cleanup step that depends on an early step and so ranks
early. The engine drops those and warns (§6 shows the warning); this view draws what it is given and
judges nothing. The alternative — shifting columns until every declared stage fits — would put a
step on the far side of a boundary it actually runs level with, which is a claim about execution
order made by something that is only a name.

One consequence worth stating: **expanding a sub-flow can push its internals across a rule** (§5.4
gives them their own block of ranks, which the boundary's own column was not measured against). The
expansion is a temporary reading aid and the rule stays where the flow's ranks put it; nothing about
the boundary changes because a container was opened.

### 5.6 Inputs and exports

**A flow's inputs are drawn as the graph's leftmost box, and a library's exports as its rightmost.**
The `params:` and `vars:` a run starts from, and the `exports:` a library hands back (001 §12.1),
are the two ends of a flow's interface; the drawing already runs left to right, so a value entering
at rank 0 and leaving past the last rank meets the reader in the order the run meets it.

**Each is a layer beside the graph, not a rank in it.** The engine owns ranks (§11.1) and this view
never re-derives them, so a panel at rank -1 or one past the last would change what every other rank
means. Each claims the gutter outside the drawing and moves no step; a flow that declares neither
draws exactly as it did before either existed.

**No edges are drawn to or from either panel.** `{{params.x}}` is read by most steps in a flow that
declares any, and an export names its step in its own row — a line to nearly every box, or one that
restates a row of text, draws a fact the reader already has. This is §5.3's reason for leaving the
slot layer off by default, applied to a relationship that is already written down.

**The inputs panel is editable while the tab shows the flow as it stands, and a record once it shows
a run.** A run's inputs are a fact about that run, so a box you could type into would be saying
something untrue; a secret param is masked as it is entered. A `vars:` row shows the expression the
file declares until a run resolves it, because §7.3 resolves them per iteration — `{{$guid}}` is the
interesting thing about a flow that has not run and the least interesting thing about one that has.

**An export row shows its `steps.<id>.<output>` reference until the step behind it ends, then the
value.** The same trade, at the other end, and the reference stays reachable on the row's hover. It
claims nothing while that step is still running: the value it holds mid-retry is the previous
attempt's, and a step that ends without producing its declared output leaves the row on the
reference rather than blanking it. A stored run written before either panel existed carries neither
list, and the panel is then simply absent — which is the truth about that run.

**A `shared.<slot>` export (001 §12.1) resolves the same way, from the slot rather than from a
step.** It has no producing step, so its value is read off `slots[].writes` — each writer paired with
the output it publishes, in declaration order — by 001 §9.1's rule: the last write whose step ran.
The walk stops at the first writer that has not settled, because a later-declared write takes the
slot whenever it lands, so until then the value is undecided and the row must claim nothing. A slot
every branch skipped stays on its reference, which is the same thing the row does for a step that
ended without producing its output.

## 6. Diagnostics

`validateFlow` (001 §13.2) runs when a flow is opened and again on every watcher change. Its
`Diagnostic[]` is the only source of correctness feedback in the UI — the renderer performs no
validation of its own, so the app and `bru flow validate` cannot disagree.

**A watcher change drops every stored description, not the one for the file that changed.** A flow's
diagnostics are not derived from its own file alone: a sub-flow decides its callers' `unknown-param`
and their reads of its exports (001 §12.2), an OpenAPI document decides every `unknown-operation` and
`unknown-field` in every flow that binds it (001 §6.2), and `flows/scripts/` and `flows/fixtures/`
decide whether a `functions.use:` or a `!file` resolves. Invalidating by path left each of those
reporting the file as it *was* until the flow that read it happened to be edited — a validator that
contradicts work already done, and the worst kind, because the reader's next move is to undo the fix.

Dropping all of them costs one `describeFlow` per **open tab**, since only a mounted pane re-describes.
Precision would mean recording which files each description was built from, which is a `describeFlow`
contract change; the blunt rule is the whole of what correctness needs, and the accounting can follow
if a describe ever becomes expensive. §4.3's draft is invalidated with them: the raw editor keys its
answer on the text it asked about, so a document changing underneath it leaves the question unchanged
and the answer stale.

**Errors block the run control; warnings do not.** This follows 001 §5.4's posture directly: an
unknown property is a warning so an older Bruno opens a newer file, and the same reasoning applies to
an app that must stay usable against a flow written by a newer version.

Diagnostics surface in three places, each carrying the stable `code` (001 §14.6):

- **The document view** — §4.3's tab, anchored at `line`/`column`, which is why `describeFlow` returns
  positions (§11.1). This is the primary surface: a diagnostic about `depends` is most useful next to
  the `depends` that caused it. §6's own list is what gets you there — a diagnostic naming a line is
  clickable, and opens the document on it (002-C U6.8). **In that document the diagnostics are marked
  in the editor's gutter** (§4.3), on the lines themselves: the list is how a reader gets to the line,
  the gutter is what makes the diagnostic visible while they are reading the file.
- **The graph** — a badge on the node whose `stepId` the diagnostic names. A cyclic dependency or a
  non-ancestor reference is a statement about structure, and the structure is what is drawn.
- **A list in the tab header** — errors, listed. Every error is listed here whether or not it also
  anchors, because an error is the answer to why the run control is disabled and that answer has to
  be somewhere it cannot be missed; a diagnostic that anchors nowhere would otherwise have no surface
  at all.
- **The run's own diagnostics (001 §13.2), listed with the errors.** These are a different thing
  wearing the same word: §14.3's describe the file, a run's describe what happened while it executed —
  a capture that could not be written, or the failure a run that died on its own could not attach to
  any step. Nothing else in this view can carry them, because they belong to no step: no node will
  badge them and no step pane will show them. They are listed rather than hidden behind a hover,
  because unlike a file's warning they are about the run in front of you and there is no second place
  to go looking.
- **A count at the end of the toolbar** — warnings, whose list opens on hover. A warning does
  not block the run, and 001 §5.4's posture means a flow written by a newer Bruno carries one
  indefinitely, as does one whose author accepted an undeclared dependency. Listed beside the errors
  they pushed the drawing down on every open and read as something to deal with before running, which
  is what the error list means and what a warning is specifically not. The count is the standing
  statement; the list is a hover away, and it opens *over* the graph rather than in front of it. It
  takes focus as well as a pointer, or the list is unreachable from the keyboard.

  It sits with the view's other controls — the data-edge toggle, the run selector — at the right end
  of their row, rather than floating over the drawing. They are the same kind of thing: what this view
  is showing, and what it has to say about it. Over the graph it was the one control that moved with
  the drawing, and it occupied a corner of the drawing to do it.

**A diagnostic can name a file that is not the flow, and the app cannot open that file.** Every
`Diagnostic` carries a `file` (001 §13.2), and for a connector-file check (001 §8.5, §14.3) that
file is the `connectors.yml` the entry is written in, with a line in *that* file — the thing to fix
is where the diagnostic says it is. The list here renders the code and the message for such a
diagnostic exactly as for any other, but its line is **stated, not offered**: `connectors.yml, line 3`,
with the full path in the tooltip, and no control — where a diagnostic in the flow itself gets the
`line N` button that opens §4.3's tab. **Opening the named file is not built**, and it is three
things rather than one: an electron read guard that will hand out a `connectors.yml` under the scope
root, a watcher on it so a fix re-validates the flows it serves, and a tab type for a file that is
not a `.flow.yml`. Until those exist the line is a fact the reader carries to their editor. The
control was withheld rather than pointed at the flow's own YAML at that number, because a control
that goes to the wrong place is worse than one that goes nowhere; the fix is a §15 item.

**A flow that does not parse still opens.** The tab shows the document view with the parse error
anchored, an empty graph, and a disabled run control. The failure mode to avoid is a file that cannot
be opened *because* it is broken, which is when you most want to look at it.

## 7. Running

### 7.1 The run control

One control, in the tab header: **Run** while idle, **Cancel** while running. No separate "run from
here" or per-step run — a flow is a graph with declared dependencies, and running a subset means
inventing semantics 001 does not define. (Running one step of a flow is a real want; §14 records it.)

Cancel maps to the `AbortSignal` of 001 §13.2. While cleanup steps run under `config.cleanupGrace`
(001 §11.3) the control shows that state explicitly rather than appearing hung — a flow with
`depends: [{ status: [cancelled] }]` steps keeps working for up to 30 seconds after cancel by design,
and a UI that showed nothing would look broken at exactly that moment.

**The state is read from the engine's `run:cleanup` event (001 §13.2), not inferred from the cancel
click.** A cancel that the scheduler has not reached yet is not the same thing as a run in its
cleanup window, and the two look identical from the renderer: only the engine knows when it stopped
scheduling ordinary steps. The control shows the state from the event's arrival until `run:end`,
which is the event that ends every other run too. The `deadline` the event carries is absolute rather
than a remaining duration, so a view that wanted to show time left could — the control does not, and
a bounded wait with no number on it is what a 30-second grace window honestly is.


**Capture hangs off that control rather than sitting beside it as a setting.** `Run` runs and
captures; a menu attached to it carries the runs you take a decision about, and today that is one —
**Run without capture** — which runs on the click that chooses it.

It was a checkbox in §7.2's panel, and three things were wrong with that. It made the ordinary run a
two-part act: read the state of a box, then press the button. It *remembered*, so a run that wrote
nothing to `.bruno-runs/` looked exactly like one that did until you went looking — and §9's pane
saying it has no capture to show is a poor moment to find out. And it stated capture as a property of
the tab when 001 §14.5 makes it a property of a run.

The menu item runs rather than arming the button, which is the whole distinction: a chooser that only
set the mode would be the checkbox again with a step in front of it. Nothing is remembered, so the
next `Run` captures — the default is what a single click does, and the exception costs two.

### 7.2 Run configuration

A panel beside the run control, following `RunnerResults/RunConfigurationPanel`'s shape:

| Control | Maps to |
|---|---|
| Environment | The `environment` tier of `RunOptions.variables` — see the scope split below. On §4.2's header rather than in this panel, where a collection keeps it |
| Variable overrides | `envVarOverrides` — the app's `--env-var` |
| Dataset | `overrides.dataset` (001 §9.4) |
| Concurrency | `overrides.concurrency` (001 §9.2) |
| Parameters | `params`, for any flow that declares them (001 §12.5) |
| Capture | **Not in this panel** — it is a kind of run, chosen on §7.1's control. §9 states what the step pane shows when a run captured nothing |

**Parameters are shown for any flow that declares them, not only a library flow.** `library: true`
says a flow is meant to be *called* by another one (001 §12.5); it does not decide whether the flow
takes params. A flow with a `params:` block is run with values for them whichever it is, the engine
refuses a run missing a required one either way, and §5.6's inputs node has always drawn the block as
the document declares it — so gating this control on the flag put the one surface that can *supply* a
value behind a property that has nothing to do with taking one. It edits the same
`configuration.params` §5.6's inputs node edits, so the two are one value with two views rather than
two values to keep in step.

**Configuration is per flow and remembered across restarts — for two of its fields.** Concurrency and
dataset are written into the existing snapshot under `extras.flows`, keyed by the flow's path, and
merged over whatever the file already held so a flow whose scope was not opened this session keeps
its settings. **Params and variable overrides are deliberately not written.** The snapshot is a
plaintext file under `userData`; a library flow's params routinely hold a password — 001 §12.5 marks
them `secret:` for exactly that reason — and a variable override is the app's equivalent of typing
one on a command line. Everything Bruno persists that can hold a secret goes through the `secrets`
electron-store instead, and this file is not that. What is left is what a run configuration is
otherwise made of, and neither field can carry a credential: how many steps run at once, and which
dataset file to read. Both halves are held in the slice for the life of the session either way, keyed
by path rather than in the pane, because `RequestTabPanel` renders only the focused tab and a
configuration in the pane's own state is discarded by every tab switch.

**The renderer never merges the variable tiers.** It sends each tier's variables *separately and
unmerged*, and `bruno-electron` flattens each one and hands `RunOptions.variables` to the engine.
001 §13.2 is explicit that handing over a pre-merged map would let two hosts disagree about
precedence; a renderer that merged would make a third. Precedence stays where 001 §7.3 puts it — in
the engine — and neither the renderer nor the main process ever computes it.

**But the renderer sends values, not a selection, because the main process has no environment to
resolve.** This app keeps environments in renderer state: `send-http-request`
(`bruno-electron/src/ipc/network/index.js:1344`) takes the whole `collection` and the whole
`environment` object as IPC arguments on *every* request, and the main process holds no map from a
collection to its environments. A flow run is given the same three objects a request is given, and
main flattens each into its tier with the `getEnvVars` the request path already uses.

Resolving the environment in main *from a name* was the first design and is rejected on two counts:

- **Secret values are not in the file.** A `secret: true` environment variable's value lives
  encrypted in the `secrets` electron-store, keyed by collection path and environment name
  (`bruno-electron/src/store/env-secrets.js`), not in `environments/<name>.yml`. A main-side read of
  the file would silently produce an empty string for every secret, and the flow would fail against
  an authenticated API for a reason nothing in the run could explain.
- **It would make a flow disagree with a request in the same app.** The renderer's copy is what
  every request already uses, unsaved edits included. A flow reading the file instead would run
  against different values than the request beside it — which is the drift this feature exists to
  remove, arriving in the one place the design was not watching.

This is symmetric with the CLI rather than divergent from it: `bru` also hands the engine values it
resolved itself (`loadEnvFromFile` for `--global-env`), and each host resolving its own tiers is exactly
what 001 §13.2 asks for. What is host-specific is *where* the values come from, which was never the
engine's business.

**Each variable's `secret: true` flag survives into main**, because the renderer sends whole variable
entries rather than a flattened map. 001 §14.4's provenance tracking needs precisely that input, and
this is the first host able to supply it.

#### Which environment, by scope

A collection-scoped flow inherits its collection's active environment (001 §5.1), so the Environment
control is the collection selector already in the app and every tier is populated as it is for a
request.

**A workspace-scoped flow has no collection, and gets the active workspace environment and the
workspace `.env` — nothing else.**

| `variables` field (001 §13.2) | Collection-scoped flow | Workspace-scoped flow |
|---|---|---|
| `globalEnvironment` | active workspace/global environment | active workspace/global environment |
| `collectionVars` | the collection's | — |
| `environment` | the collection's active environment | — |
| `processEnv` | collection `.env` | workspace `.env` |
| `envVarOverrides` | run configuration | run configuration |

The Environment control for a workspace flow is therefore the app's own workspace-environment
selection, not one the flow keeps privately: it selects the active environment through
`selectGlobalEnvironment`, exactly as the selector in a collection's header does, and `tiersFor` reads
that selection and needs no notion of a flow having chosen one.

**It sits on §4.2's flow header rather than in this panel**, at the end of the row, because that is
where a collection's header keeps it — this is the one control here that someone already knows the
location of, and the run configuration is not that location. The rest of this table is a flow's own.

**It is upstream's list, composed rather than copied.** `EnvironmentListContent` — the body of the
selector a collection's header shows — is written against environments rather than against a
collection, so search, colour badges, the active tick and the *No Environment* row come with it, as
does its stylesheet. What is not reused is the selector *around* it: that opens on a Collection tab and
keys its configure and create paths off `collection.uid`, and the collection a workspace flow borrows
(§4.2) is the workspace's scratch one, whose environments must never show through as chrome. Its
configure, create and import actions land where all three happen — the workspace's environments.

A flow tab borrows a collection to exist and then hides that collection's chrome, and the environment
selector went with it — so before this there was nowhere to make the choice while looking at a flow,
and a run silently used whatever was last selected elsewhere in the app. Selecting *no* environment
stays available: a flow taking every value from a `.env` or an override has made a choice, not an
omission.

**Workspace environments and global environments are one mechanism in this app, not two.**
`renderer:get-global-environments` serves them from `workspaceEnvironmentsManager` when a
`workspacePath` is present and from the app-data store otherwise
(`bruno-electron/src/ipc/global-environments.js:138`), the `main:workspace-environment-*` file events
refresh the same `globalEnvironments` slice, and `EnvironmentSelector` offers exactly two tabs. 001
§5.1 describes these as two tiers; §11.4 records the correction.

Two alternatives were rejected. **Letting a workspace flow borrow a collection's environment** gives
it more reach, but a workspace flow spans services by definition, so binding it to one collection is
arbitrary — and it makes the same flow behave differently depending on a dropdown that has no CI
equivalent. **Flow-scoped environment files** are cleaner conceptually and are a new on-disk artifact
needing a format, a schema and a `bru` equivalent, which is 001's territory rather than this spec's.

Configuration is per flow and remembered across app restarts through the existing snapshot
middleware, not written to the flow file. A run configuration is a property of who is running, not of
the flow — writing it back would make `.flow.yml` differ between two people running the same test.

**Two of the four controls are what persist: `Concurrency` and `Dataset`.** `Parameters` and
`Variable overrides` are held in the slice for as long as the app runs and are not written to the
snapshot. The snapshot is plaintext under the app's `userData`, and both of those are places a person
types a value themselves — a token, a tenant id, a password a library flow declares as a secret param
— where the two that persist are a number and a path to a file already on disk. Bruno keeps typed
secrets in the encrypted `secrets` store rather than in this file, and a run configuration is not a
reason to make it the second place they live.

What that costs is real and is not decided here: a per-flow override someone sets every morning is
one they retype every morning, and nothing in the panel says the two halves behave differently.

### 7.2b The `collection` auth profile the app supplies

001 §6.4's implicit `collection` profile is the host's to supply, and the app supplies it for every
collection-scoped run: `RunOptions.authProfiles.collection`, carrying the collection's own configured
auth. A workspace-scoped run supplies nothing, and `auth: collection` there is
`unknown-auth-profile` — the truthful answer rather than an empty profile that would send a step out
unauthenticated in silence.

**Read off disk, and flattened by the engine's helper.** The block lives in `collection.bru` or
`opencollection.yml` depending on the collection's format, and the main process reads whichever is
there. It does *not* build the collection tree the renderer holds: the request path is handed its
collection by the renderer, and main's one cache is keyed by the `collectionUid` the renderer mints
with `uuid()` — which a flow host, handed a path (§7.2), has no way to derive. Turning the stored
block into a profile is the engine's `collectionAuthProfile` (001 §13.1) rather than a flattening of
the app's own, because the CLI reads the same two files and a copy each is a copy that can drift.

**It is always supplied for a collection-scoped run, `mode: none` included.** A collection whose auth
is `none`, is `inherit`, is absent, or whose root file will not parse all yield the `none` profile —
never an exception. 001 §6.4 promises a collection flow "authenticates exactly as the collection
does", and a collection that authenticates with nothing is still one of those; a flow that never says
`auth: collection` must not start caring whether `collection.bru` parses.

### 7.3 What the app supplies that the CLI does not

The `ExecuteRequest` port (001 §13.2) is `bruno-electron`'s existing `ipc/network` path, so a flow
step gets the app's proxy settings, client certificates, cookie jar and OAuth2 token cache without
flows implementing any of it. This is the concrete payoff of 001's port design and the reason a flow
run in the app can differ from one in CI only in configuration, never in mechanism.

**`RunScript` runs against the flow's scope root, which for a workspace flow is the workspace.** The
VM resolves `require` against a path and refuses to start without one, so a host handing it nothing
turns every one of 001 §8.2's script positions — an `outputs` script, a `when:` condition, a
`shouldRetry` — into a `script-error` on the step, blaming the author's script for something the host
did. A workspace-scoped flow has no collection by construction (§7.2), so this is not an edge case
there; `bru` already falls back the same way, which is what keeps a script's behaviour identical in
both hosts.

**Which sandbox that script runs in is keyed on the collection's own setting, and its absence means
`safe`.** `jsSandboxMode` is a collection's, so a workspace-scoped flow has no answer to read — and
the absent answer has to mean something. It means QuickJS: the default `bru run` already takes, the
default a collection gets when nobody has chosen, and the default `bru flow run --sandbox` carries
(001 §8.2). Keying the gate on whether a collection root exists made the absence mean `developer`
instead, which handed `node:vm` to precisely the flow the app can least attribute to a collection's
own decision. **Only a collection that chose `developer` reaches `node:vm`**; the scope-root fallback
above is then the path that VM is given, not a second gate.

**A flow step's proxy and client-certificate configuration is the collection's, and the app
interpolates it with the run's own variables.** `configureRequest` is what applies both, and it
interpolates a certificate's `domain`, `certFilePath`, `keyFilePath`, `pfxFilePath` and `passphrase`
and a proxy's `protocol`, `hostname`, `port` and `auth` out of the maps it is handed. The flow host
hands it `StepContext.variables` (001 §13.2) as `runtimeVariables` — that map is already 001 §7.3's
chain resolved for this step, so re-splitting it across the slots whose only purpose is precedence
would invent a precedence the flow does not have. The result is that a `{{variable}}` in a
collection's proxy or certificate config resolves for a flow exactly as it does for a request beside
it, with no second implementation of the interpolation here.

## 8. Watching a run

### 8.1 The event stream

`FlowEvent`s (001 §13.2) cross IPC on `main:flow-run-event` and fold into the flow slice. Events are
small and structured-clone-safe by contract, so nothing here needs to trim them.

**Events are batched per frame in the main process** before being sent, following
`main:mock-server-request-log-batch` (`bruno-electron/src/app/mock-server/mock-server.js:210`). A
run at `concurrency: 5` with polling steps emits `step:attempt` at request rate; one IPC message and
one dispatch per frame is the difference between a smooth graph and a renderer that spends the run
in reconciliation.

**A run in this view always ends**, because 001 §13.2 guarantees `run:end` follows `run:start`. The
slice has no timeout of its own and needs none: a run's terminal state is an event like any other, and
inventing one here — a spinner that gives up after N minutes — would be the app deciding a run's
outcome from the outside, which §8.2 gives the engine.

Batching preserves order within the batch, which is all 001 §13.2 guarantees anyway — it promises
`step:start` before `step:end` and both inside their iteration, and explicitly requires consumers to
key on `id` and `index` rather than assume adjacency.

### 8.2 Node states

A node is in exactly one state, and the four terminal ones are 001 §14.6's, unrenamed:

| State | From | Shown |
|---|---|---|
| pending | before `step:start` | outline only |
| running | `step:start` | a halo travelling around the box |
| retrying | `step:attempt` beyond the first | the same halo, in the retry colour, plus `attempt n/m` on the node |
| `success` | `step:end` | green, with status code and duration |
| `failed` | `step:end` | red, with the reason (001 §14.6) |
| `skipped` | `step:end` | muted, with the reason |
| `cancelled` | `step:end` | muted, distinct from skipped |

**The reason is on the node, not behind a click.** 001 §14.6 defines 14 of them and the distinctions
between four skip reasons are the substance of a run's outcome — `condition-false` is the flow
working, `unresolved-dependency` is usually a real failure that 001 §11.2 deliberately reports as a
skip. A UI that showed a uniform grey "skipped" would erase the distinction the vocabulary exists to
draw.

**The message that goes with it (001 §14.6) is on the node's hover.** A node has room for a state and
a reason and no more, and the message is a sentence — but the reason alone routinely names nothing to
act on. `unresolved-dependency` is the case that forces this: the run's verdict is *failed* while
every node it drew is green or grey, and the one fact that explains both — which reference was never
produced — is on the skipped node and nowhere else. Hover rather than a fifth line, so the graph does
not resize itself around whichever step happened to fail; §9's pane shows the same message in full for
the step being read, and §5.3 marks the data edge the missing value should have travelled along.

**Both markers answer to the run as well as to the node.** A node's state is the last thing the
engine said about that step, so one that announced `step:start` and never announced its end reads
`running` for as long as the tab is open — true of the report, and false about the world the moment
the run ends. 001 §13.2 guarantees the stream terminates, so the run's own terminal state is the
engine's answer to *is anything still in flight*, and it is the one an in-flight marker asks. Nothing
is invented to cover the gap: the node keeps the status it was given, and §9's pane says plainly that
the run ended without the step reporting rather than repeating `running` beside a run that is over.

**`retrying` is a first-class state for the same reason.** 001 §11.1 makes polling the mechanism for
waiting on asynchronous state, and a 20-attempt poll that renders as "running" for a minute is
indistinguishable from a hang.

**A loop says how far it has gone, as a poll does** ([006](./006-step-loops.md) §9). A step with
`loop:` is one node, and it stays `running` while its iterations go by, so the node's last line says
`iteration 3/8`, from `step:iteration`, and keeps `iteration 3/8` after the step ends, from
`StepResult.loop`. A cursor cannot say the total, and the node says `iteration 3`. Where an
iteration retries, the node says both: `iteration 3/8 · attempt 2/3`. The attempt is that of the
iteration, taken from `step:attempt`, which names its iteration for this reason. The footer marks the
step `loop 25`, with the largest number of iterations it can run.

**The halo moves, and its colour separates the two states.** Motion is what distinguishes a request
in flight from a step drawn in a state it reached and stopped in — a static border says the same
thing about a step that is working and one that is wedged. It turns *around the box* rather than
pulsing it, so a graph with several steps in flight under `concurrency > 1` (§8.3) reads as several
things happening rather than as a flashing diagram. The retry colour is what makes a poll legible
from across the graph without reading the attempt count on the node, which is the distinction this
state exists for. Under `prefers-reduced-motion` the ring holds still: the colour still says the step
is in flight, and only the motion goes.

**A step that ran to an outcome says what it cost, on its box.** Beside its state a `success` or
`failed` step carries how long it took, and how many attempts when it took more than one — `3
attempts · 1.24s`. Those are the two numbers a reader opens §9's pane for on a slow run, and on the
box they are comparable across the whole drawing at once. A step that never ran has neither. A
`loop:` step says only its duration: its attempts are summed over its iterations
([006](./006-step-loops.md) §4), which is not a count of retries.

### 8.3 Concurrency and iterations

Multiple nodes are in `running` simultaneously under `concurrency > 1`, which is the point of drawing
a graph rather than a list — the shape of what is in flight is visible.

A dataset flow (001 §9.4) gets an **iteration selector**; the graph shows one iteration at a time,
with a per-iteration status strip above it. Iterations are independent by contract — their own
`steps.*`, their own shared slots, their own cookie jar — so overlaying them on one graph would
require a node to hold several states at once and mean nothing in particular. Under `parallel: > 1`
several iterations advance at once and the strip shows that; the selected iteration is just which one
is drawn.

### 8.4 The run summary

**While a run is live, the place the summary will take holds a progress bar**: the steps with an
outcome out of the steps of the flow, as a bar and as `3 / 12`. A run of minutes otherwise has nothing
between the halo on one node and the verdict at the end that says how far along it is. It is counted
over the flow's own steps — a sub-flow's internals report as steps too (001 §13.2), and counting them
would grow the total as the run reached each `uses:`, which is a bar that moves backward. A
`dataset:` run has no single count to give, and §8.3's strip already says where each iteration is.
Both numbers come from events §8.1 already folds; nothing is derived that the engine does not report.

**A run that ends failed opens on its failure.** When `run:end` reports `failed` and no step is
selected, the first step that failed is selected — in the order the run reached them — and §9's
pane opens on it. A run can fail through a step that did not (001 §11.2); then it is the first step
001 §13.2's `decidedBy` names. A sub-flow's internals are passed over for the `uses:` step that
failed with them, which is always on the drawing where they are only while it is expanded (§5.4).
**A selection the reader made is left alone**: a step open in the pane is a statement about what is
being read, and the verdict is not a reason to move it.

**The store says which selections the run made**, because §9's pane treats them differently from
the reader's own. A step the run selected:

- **opens on the tab that explains the failure**: *Assertions* when an assertion failed, *Validation*
  when the request or the response broke its schema. Any other failure — a transport error, an
  exhausted retry, a timeout — is said by the reason above the tabs, so the pane opens where it
  always does;
- **is shown even when the pane was put away** (§9). The verdict is the one thing the reader has not
  seen yet, and a failed run that selected a step into a hidden pane would read as a run that
  selected nothing. Putting the pane away again counts as the reader's own choice about that step,
  and the preference holds from then on.

Any selection the reader makes — of another step, or of the same one — ends this, and the step is
then an ordinary selection.

A header line from `RunResult.summary`: total, passed, failed, skipped, cancelled, plus elapsed time
and the flow's own status word. 001 §14.6 keeps flow status (`passed`/`failed`/`cancelled`) lexically
distinct from step status (`success`/…) precisely so a summary is unambiguous about what it
describes; the UI uses the same two vocabularies in the same two places.

**An origin badge sits beside this line, at the top right of the run view — host and
environment(s), e.g. `cli · staging`.** It reads 001 §13.2's `RunResult.origin`: the app stamps
`host: 'app'`, and the environment name is whatever §7.2's run configuration selected, resolved
through the same electron host a request already runs against; `bru flow run` stamps `host: 'cli'`
and its own `--global-env` name (001 §14.1), so this badge and the CLI's JUnit suite
properties (001 §14.8.1) read the one recorded field rather than two that could disagree. The badge
shows for a live run and a past one alike, and shows nothing — not a guess — for a run recorded
before the field existed.

**A verdict the counts do not account for names the step it fell on**, as a control that selects that
step. The counts tally step statuses, and 001 §11.2's `failOnUnresolved` fails a run through a step
that is *skipped* — so this line can read `failed` over `0 failed` with every node in the graph green
or grey, which is the one run outcome the whole view otherwise explains nowhere. Selecting the step
opens §9's pane on it, where its reason and 001 §14.6's message are, and the graph highlights the node
on the way: one click from the verdict to the sentence.

**The steps come from 001 §13.2's `decidedBy`, and the displayed iteration's rather than the run's.**
Scanning the steps for `unresolved-dependency` instead would name one that opted out of the rule —
`failOnUnresolved` is per-step and `StepResult` does not carry it — which is the same class of mistake
as computing a status here. §8.3 draws one iteration at a time, so a cause from another row would
point at a node that ran perfectly well in the one on screen. A step the graph already draws red gets
no mention: it says it itself, in the place that shows what it was.

### 8.5 Flow requests in the DevTools network tab

**Every request a flow sends appears in the app's DevTools network tab, beside the ones sent from a
request tab.** A flow is the app sending HTTP, and a panel that lists what the app sent is either
complete or misleading — a user who opens it mid-run and sees nothing concludes the flow never
dispatched, which is exactly the failure it would be used to diagnose.

Nothing about the panel makes this automatic. It lists the requests the app's request store kept and
each collection's `timeline`, both fed from the `send-http-request` path; §7.3 deliberately routes a
flow through `configureRequest` directly rather than through that handler, so a flow's requests reach
neither and the panel has no source for them. The dispatch port therefore reports each request it
sends, on `main:flow-request-log-batch`, and the panel merges those rows into its list.

**Flow rows follow the panel's own scoping.** The panel lists only the active workspace's collections
(the scratch collection included) and only what was sent since it was last cleared. The merge happens
inside the panel's list-building, against the collections it has already scoped to and the clear
time it already reads, so a flow row appears and disappears under exactly the rules a request tab's
row does. A workspace-scoped flow's rows borrow the scratch collection (below), so they show in their
own workspace and in no other.

**The port reports, not the engine.** 001 §13.2 bounds what a `FlowEvent` carries rather than
forbidding bodies outright: a `step:end` carries a `preview` of the request as sent and the response
body, each cut at `config.capturePreviewBytes` and masked before the cut (001-C R9.4), and the whole
body lives in the capture. Adding a *request* event carrying an unbounded body would break that bound
for every host including `bru`, which has no panel to feed. The port is the app's own request path and already
holds the request and the response; reporting from there costs the engine nothing and leaves the CLI
unchanged.

**A flow request is mapped into the timeline entry the panel already reads**, so nothing downstream
of the merge learns that flows exist. Two fields need a rule of their own:

| Field | Value |
|---|---|
| collection | The collection owning the flow; for a workspace-scoped flow (§7.2), the workspace's **scratch collection** |
| row identity | `runId:stepId:iteration:attempt` — an attempt is the finest selectable thing, so a 20-attempt poll (§11.1) is 20 rows |

**Every row names a collection, including a workspace-scoped flow's.** The obvious alternative —
leaving those rows unattributed, since the flow genuinely belongs to no collection — is what the
details panel cannot take: it resolves a collection from the row and hands it to the response viewer,
which dereferences `collection.uid`, so an unattributed row crashes the renderer rather than reading
as anonymous. Borrowing the scratch collection is the same answer §4.2 already gives for the flow's
own *tab*, and for the same reason: everything in this app belongs to a collection, and a
workspace-level thing belongs to the workspace's scratch one. A row whose named collection has since
been **closed** takes the same fallback. Nothing displays the collection, so nothing misreads it.

**Headers are masked with the run's own policy** — 001 §14.4's denylist extended by
`config.redactHeaders`, the same set the capture masks. The panel is a second reporting surface, not
an exemption from the one rule 002-C R3 pins; a masked token that the network tab printed in full
would not be masked at all. Applying the *run's* policy rather than the built-in denylist is why
`FlowContext` carries `redactHeaders` (§11.4).

Three limits, each stated rather than discovered:

- **A body larger than 1 MiB is reported as absent, with its size.** Unlike the single response of
  an ordinary request, a run's bodies accumulate — one per attempt — and the capture holds the real
  bytes, which is where §9 already sends you to read one.
- **Only a textual request body is reported.** `binary` and `multipart` bodies are the two the
  capture describes structurally (001 §14.5); restating that summary here would put a second, weaker
  description of a body in the app.
- **A request that got no response shows an empty status.** That is what happened, and the step's
  own `transport-error` reason (001 §14.6) is on the node.

The log is capped at 500 entries and is not persisted — the snapshot middleware serializes a curated
subset that does not include it, so this surface is in-memory and local to the running app. Anything
worth keeping is in the capture.

## 9. Inspecting a step

Selecting a node opens the step detail pane, and **clicking the selected node again clears the
selection** — the click that made the statement is the one that takes it back. Nothing else does: the
pane has no close control of its own, and a graph with no way back to nothing-selected is one whose
§5.3 focus and §5.2 follow can both be entered and never left.

**The pane is an inspector that stands to the right of the graph**, at the tab's full height. It was
a pane below the graph, which gave it the tab's width and a share of its height — and everything it
shows is read downward: a list of headers, a table of assertions, a body. Below the graph a response
was read through a slot a few lines tall while the width beside it stood empty. Beside the graph the
pane has the height those lists want and takes width instead, which is the axis §5.2 spends on ranks;
the cost is real, and §5.2's scale and the control below that puts the pane away are what answer it. With nothing selected the same place holds the
flow's own settings ([005](./005-api-flow-builder.md) §6.8), so the graph's width does not change
with the selection.

| Tab | Content |
|---|---|
| Request | The materialized request — method, resolved URL, headers, body — as sent (001 §7, §13.2's `requestHeaders`) |
| Response | Status, headers, body, duration |
| Assertions | Each `assert:` entry with its **actual** value then its **expected** one — the order 001 §10.2 writes them in on the line beside them — under named columns, as recorded for the attempt |
| Validation | Request-schema and response-schema outcomes (001 §10.1), as recorded for the attempt |

**The pane shows one attempt, and the attempt is chosen on its header rather than on a tab.** 001
§14.5 writes one capture per attempt, holding that attempt's request, response, assertion outcomes
and schema-validation outcomes — so all four tabs are attempt-scoped and one selection governs them
together. A fifth tab listing the attempts put the choice in one place and its effect in another: you
selected attempt 3, remained on a tab that showed only a list of attempts, and nothing appeared to
happen. The chooser therefore sits between the step's id and its outcome, beside what it re-keys. It
carries no label, because it always shows a value and that value names what it is.

**A step with `loop:` has an iteration chosen beside its attempt** ([006](./006-step-loops.md) §9).
The iteration selector sits before the attempt selector on the same header and does the same thing:
001 §14.5 writes the attempts of each iteration to `<step>/iteration-<n>/`, so choosing an iteration
re-keys the capture every tab is read from, and the attempt selector then offers the attempts of
*that* iteration. It opens on the iteration that decided the step — the match, or the failure, and
else the last — on its final attempt, which is the one the step's own outcome was built from. While
the loop runs it follows the newest attempt that has a capture, as above: the retrying iteration's
earlier attempt, and else the iteration before. The labels count from 1, as attempts do, and the
title of the selector gives `loop.index`, which is what a flow and the capture directory call it.
A `uses:` step that loops has no iteration to choose, because its requests are the steps inside its
sub-flow. The attempts of an iteration are known from `StepResult.loop.attemptsPerIteration` once the
step ends, and from `step:attempt` while it runs.

**Every tab is the chosen attempt's, or none of them is.** Reading the verdict from `StepResult`
while reading the request and response from a capture is the mix that makes a poll unreadable: 001's
engine builds `StepResult` from the attempt that *settled* the step, so a poll that failed twice and
then passed showed a passing assertion beside attempt 1's failing response. 001 §14.5 already records
each attempt's own outcomes for exactly this reason, and §11.2 types them onto `StepCapture`.

**It opens on the final attempt** — the one the step's own outcome was built from, so opening a step
is opening its verdict, and a poll that settled on attempt 12 opens on the response that settled it
rather than on the first of eleven that did not. While the step is still running the final attempt is
the one in flight, whose capture has not been written yet, so the pane follows the newest attempt that
*has* one and a poll's responses appear as they arrive; choosing an attempt stops the following. The
in-flight attempt is offered as well, and reads as "Attempt n has not finished" rather than as a
failed read — the same readiness rule stated below.

**A step still in flight turns a spinner beside its attempt selector.** §9's header shows a step's
status and duration only once they are the step's own (below), so a running step's header would
otherwise be indistinguishable from a finished step's whose events this pane missed. It stays up
across a poll's retries for the reason §8.2 gives for the halo: `retrying` is the same request still
in flight, and a spinner that stopped between attempts would say it had landed. The two surfaces use
one pair of colours, so the pane and the node being read never disagree about what is happening.

**The reason's message (001 §14.6) sits above the tabs**, where it is read whichever one is open — and
it has to be, because the steps whose message matters most have no tab that could carry it. A skip
never dispatched: its request, response, assertions and validation tabs are four ways of reporting the
same absence, and the message is then the only thing on the pane that says anything about why.

**Four things stay the step's: its status and reason, that reason's message, its duration, and its
declared outputs.** No per-attempt form of them exists to show — 001's engine measures the duration
across every attempt and the delays between them, and §11.2 keeps the outcome and the outputs out of
the captures deliberately, because copying them into each would let the copies disagree. On the final attempt they *are* that
attempt's, which is why the pane opens there and shows them without qualification; on an earlier
attempt they describe a different call, so the header drops the status, its message and the duration,
and the response tab drops the outputs. The step's verdict is on its node in the graph throughout, which is why
withholding it here costs nothing.

**A step whose capture was never written says that, rather than that one could not be read.** 001
§14.5 lets an artifact write fail without failing the run, so a step can have dispatched, been judged
and have nothing on disk — and `StepResult.capturePath` is how the run says which. Reading anyway
renders a file that was never written as a read this pane got wrong, and points at the wrong half of
the problem: the reason is on the run's diagnostics above, which is where the pane sends the reader.

**A `uses:` step reports what it is, rather than a capture that went missing.** 001 §12 has the
container dispatch nothing of its own — its requests, assertions and schema checks are the sub-flow's
steps, which the run reports under namespaced ids and §5.4 draws once the container is expanded. Its
`StepResult` carries no `capturePath` and never will, so the paragraph above is a false statement
about it, made in the one place a reader goes looking and pointing at run diagnostics that say nothing
about it. All four tabs say what the step is instead, and offer the expansion with it: the steps
holding the answer are not on the drawing while the container is collapsed, and a reader who has
opened this pane is already looking for them.

What the container does have of its own is already here — `subflow-failed`, 001 §14.6's message
naming the internal steps that failed, and on the response tab the `exports:` it read out of the
sub-flow.

**Under capture-disabled runs there is no attempt to choose.** The chooser is absent, and the
assertion and validation tabs render `StepResult`'s step-level outcomes — the one case where they are
not an attempt's, and the case where nothing else exists to show.

**"As sent" is meant literally, and it is why 001 §13.2 grew `requestHeaders`.** A step's declared
headers are rarely the ones that went out: the content type comes from the body, the `Authorization`
from the resolved auth profile, cookies from the jar — all applied by the host, after the engine has
handed the request over. A pane showing the declared set displays nothing at all for the common step
that declares no headers, while the request it is describing carried several.

**Headers are labelled and grouped**, on both tabs, with an explicit statement when the capture holds
none. Unlabelled rows sat flush against Method and URL and read as more of the same list, which is
the other half of a header section that appears to be missing.

**A capture is read the way it was written.** 001 §14.5 nests a run's captures under `iteration-N`
only for a `dataset:` flow, so `readCapture` is given an `iteration` only when `describeFlow`
reported one. Naming iteration 0 for a flow that has no dataset reads a directory that was never
created.

**A capture that could not be read is reported as that**, never as a step that sent nothing. The two
are different facts about the run, and only one of them is the pane's to assert.

**A capture is not read until the attempt that writes it has settled.** 001 §14.5 writes an
attempt's file *after* the attempt returns — `step:attempt` announces the request going out, the
capture is recorded when it comes back — so the window between the two is a period in which the file
legitimately does not exist. The pane's readiness comes from the node the events fold into: a step
still in flight has a capture for every attempt *before* its current one, a step that has stopped has
one per attempt it made, and a step that made none (skipped, or cancelled before it dispatched) never
will. Those three cases read as **waiting**, **readable**, and **nothing was sent** respectively.

This is the one place where §11.2's "a missing capture is a caller error" is a rule the *caller* has
to keep. The failure it prevents is specific and was observed: selecting a step and then starting the
run puts `run:start`'s capture directory in front of a pane that has not seen any step finish, so the
read fires against an empty directory, fails, and — because nothing re-reads on `step:end` — stays
failed until the pane is closed and reopened. Deriving readiness from node state is also what makes
the recovery automatic: the same event that ends the step changes the input the read is keyed on.

**Bodies come from the capture, fetched on demand.** 001 §13.2 excludes bodies from events
deliberately — every event crosses IPC, and attaching payloads would serialize them twice for data
the UI needs only when a step is opened. Opening a step reads its capture through
`renderer:flow-read-capture` (§11.2); the pane shows a loading state for the moment that takes.

What the events *do* carry — status, reason, attempts, duration, declared outputs — renders
immediately, so a step's verdict never waits on a file read. The assertion and validation *tabs* do
wait, because which attempt's outcomes they show is the question the capture answers.

**The split between the graph and the pane is dragged, and remembered.** §5's graph and this pane
compete for one screen, and which one you want bigger changes with what you are doing — following a
20-node graph, or reading a response body. A fixed share is wrong for both. The handle between them
changes the pane's width and clamps so neither side can be dragged away entirely — each keeps 320px
— double-click hands the pane back to its default of 400px, and the width persists across tabs and
launches, because re-dragging it for every flow is what a preference exists to avoid.

The stored width is **re-clamped when the window shrinks**: a pane dragged wide in a maximized window
would otherwise reopen in a small one having eaten the graph, and the graph is what the tab is for.

**The pane can be put away.** A control at the end of the toolbar, and Ctrl or ⌘ with a full stop,
hide it and hand its width to the drawing; the same control brings it back. The choice is kept
beside the width, so a reader who wants the graph alone is not asked again for every flow.
**Selecting a step brings the pane back**: a selection is a request to read or edit that step, the
pane is the only place that happens, and a click that selected a step and showed nothing would read
as a click that did nothing. Opening a panel's settings tab (§5.6) does the same. A stored run with
nothing selected has no pane (005 §6.8), and so no control.

**A body opens at the width of the tab.** The pane is a column sized for a form, and a body is the
widest thing a step has. Each body carries a control that opens a view over the graph and the pane
together, showing the request and the response side by side, either one alone, with line wrapping
that can be turned off and a copy control per body. It names the step and its outcome, and under the
bodies it gives the attempt's assertions as a count, naming each one that failed.

**Each body in the wide view has a Find control**, which opens the search the body's editor already
has — the same one its own key opens while the body has focus. Escape in the search closes the search
and leaves the view open. A body the editor does not draw — a binary, an upload — has no control.

**A JSON body can be filtered with a JSONPath.** The Filter control on a body opens a field; with a
path in it the pane shows what the path selects — every match, as a list — in the body's place, with
the count beside the field, and Copy copies what is shown. Escape in the field closes the filter and
the body is back. A body that is not JSON has no Filter control.

**Compare sets the request body against the response body**, line by line, when both are text. A
JSON body is compared with its keys in one order and one indentation, since the order a server wrote
its keys in is not a difference. A line only the request has and a line only the response has are
marked `−` and `+` in the accent and the info blue — not red and green, which mean a run outcome
([§8.2](#82-node-states)). Two bodies with no difference say so.

**A code editor on a flows surface is drawn in the flows colours**: its background, gutter, selection
and syntax come from the fork's tokens, by a stylesheet scoped under the surface. Upstream's
`CodeEditor` is not edited ([§12](#12-fork-isolation)). Syntax keeps to the blues and violets around
the accent, for the same reason Compare does.

**`W` in the pane opens the wide view**, for a reader who came to the pane by the keyboard (§5.2's
Enter). It is a bare key, so it is left alone wherever a key is text — a field, or an editor — and
Escape closes the view as it does when the control opened it.

It is a view of the attempt the pane is reading, not a second reader: the pane hands down the
capture it loaded and the way it draws a body, so the two cannot disagree about which attempt is on
screen. It closes on its own control and on Escape, and that Escape goes no further — the step stays
selected. Selecting another step or another run closes it, since what it was showing is no longer
what the pane holds.

**Declared outputs are shown with their values**, as the run's answer to "what did this step
contribute". This is the inspection counterpart to §5.3's data edges: the edge says a value moves,
the pane says what it was.

They belong to the **response tab, directly above the body**, because the body is what 001 §8.1 read
them out of — a value and the bytes it was extracted from are read together or neither is worth much.
Above the tab strip instead they are on every tab, most of which have nothing to do with them, and
furthest from the one thing that explains them. They arrive in `StepResult`, so they render on a
capture-disabled run too — the same reason assertion and validation outcomes survive one.

**Under `--no-capture`'s equivalent** — capture disabled in run configuration — the request and
response tabs state that captures were disabled rather than showing empty panels. Assertion and
validation outcomes still render, because they arrive in `StepResult`.

**Whether a run has captures is a property of that run, read from the run**, never from the run
control. 001 §13.2 reports `captureDir` at `run:start` and omits it when capture was off, and §11.2's
stored runs carry the directory they were read from, so the directory's presence *is* the answer for
a live run and a past one alike. Reading the checkbox instead ties what a *finished* run can show to a
setting for the *next* one: unchecking it to configure the next run blanks the captures of the run
you are looking at, and §10's stored runs — which were written by a different process on a different
day — inherit whatever the control happens to say now.

Redaction (001 §14.4) is applied by the engine before emission and before writing captures, so the
app displays what it is given. 001 §14.4's masking has no override in either host, so a secret
hidden in CI output is hidden here too, and for the same reason.

## 10. Past runs

The run pane's run selector lists the run directories under `.bruno-runs/` for the scope that owns
the flow (001 §14.5), newest first, each showing its timestamp, status and step counts from
`summary.json`, and the environment it ran against — one small extra read of `run.json` per entry,
the same read `flowChanged` already costs (§11.2).

**A past run opens into the same view as a live one.** The graph, node states, step detail and
attempts are identical; only the source differs — `summary.json` and the capture files rather than a
live event stream. Building a second, weaker viewer for stored runs would guarantee the two drift,
and the stored form is a superset of what events carry.

Three properties this inherits from 001 §14.5 rather than inventing:

- **CI runs open locally.** The capture layout is a 001 contract written by the CLI, so a
  `.bruno-runs/` directory downloaded from a build artifact opens in the app exactly as a local run
  does. This is the strongest argument for reading the directory format rather than an app-private
  store.
- **Nothing is pruned, and the app never will.** 001 §14.5 keeps every run: the directory is
  gitignored, grows with each run, and is the user's to clear. Managing those files is theirs and not
  the app's — 001 §3 makes it a non-goal, and there is no removal port for a viewer to reach even if
  it wanted one. The UI shows what is on disk.
- **Redaction already happened.** Captures are written redacted, so nothing here needs to filter.

Runs from a *different* flow in the same scope are excluded — `run.json` names its flow, which is
why the filter works on a run that has not finished as well as one that has.

**A run directory with no `summary.json` is an interrupted run**, and is listed as one. The file is
written when a run ends, so its absence means the process died before that — a `SIGKILL`, a crash, or
a machine losing power. 001 §11.3 covers the cases the engine can see and cannot cover this one by
construction.

Such a run still opens: the step directories that exist render as the steps that completed, and the
rest show as never-started. This is worth supporting rather than hiding, because a run that died
without writing its summary is one of the few situations where the captures are the only evidence of
what happened. What it must not do is claim an outcome — an interrupted run has no status, and
showing it as `failed` or `cancelled` would assert something nobody recorded.

**This is what 001 §14.5's `run.json` is for** — written when the run starts, carrying `runId`, the
flow's path and `startedAt`. Without it an interrupted run cannot be attributed to a flow at all: the
directory is named for a timestamp and a short id (`2026-08-05T14-22-01Z-a3f9`), and the only thing
naming the flow would be the `summary.json` that was never written. The selector filters by flow
(above), so an unattributable run could not be listed under the flow that produced it.

The same file fixes the live case, which is not an edge: a run *currently in progress* has no
`summary.json` either, so §10 cannot list the run the user is watching without it. `listRuns` reads
`run.json` for identity and `summary.json` for outcome, and an entry with the first and not the
second is either running or interrupted — distinguishable because the engine knows which runs it
owns.

**Whether a run finished is a separate field from what its outcome was** (§11.2's `state` beside
`status`). Adding `running` or `interrupted` to the same slot that carries 001 §14.6's
`passed`/`failed`/`cancelled` would grow a contract vocabulary from the UI side, which §14.6
forbids — those strings are parsed by CI. A run in progress has no outcome yet and an interrupted one
never got one; both are the absence of a status, not a new value of it.

The addition is additive and changes no existing field, so it costs nothing under 001 §15. §11.4
records why it was needed.

The selector's default is the current or most recent run for that flow, so opening a flow after a
failed run shows the failure rather than an empty graph.

**`current` is always one of the options, and a run ending does not go back to it.** Every other
entry is a record of something that already happened; `current` is the flow as it stands on disk,
and it is the only one whose graph can have moved since the newest run — §4.3 makes editing the file
a first-class action, so a stored run's snapshot and the current text diverge as a matter of course.
Offering `current` only while no run is open puts the flow-as-it-is out of reach the moment a run
finishes, which is exactly when the file is most likely to have changed. Returning to it is a
choice rather than something the end of a run performs: the run that just finished stays selected,
because its outcome is what the run was for, and `current` is a second act.

A run started **without** capture never gets a directory and so is never in this list. While it is
the run in the view the selector names it as that run rather than showing `current`, which would
claim the graph is the flow as it stands when it is showing a run's outcomes.

**The selector is locked while a run is executing.** Every entry in it replaces the run state events
are being folded into, and a live run has nowhere to be restored from — 001 §13.2's `run:start` is
what creates it, and it has already been sent. Leaving a run in progress would drop the remainder of
its events and take §7.1's Cancel control with them, mid-run.

**A live run pins its graph too.** 001 §13.2 reports the snapshot at `run:start`, and the tab draws
it for the run in progress exactly as it does for a stored one. Without it, saving an edit while a run
executes redraws the running graph from the new file — the watcher clears the stored description on
the save, so the tab would follow the edit rather than the run it is watching. Under a capture-disabled
run there is no snapshot to report and the view falls back to the file, which is the same degradation
§9 states for that case.

**A past run draws the graph it executed, not the flow's current one.** 001 §14.5 records the
description at run start, and §11.2 returns it; the tab draws that in preference to the live
description whenever a stored run is open. Drawing today's graph instead is not a cosmetic mismatch —
it drops a renamed step's outcome, shows a step added since as one that never ran, and draws edges
the run never had, all silently. §4.3 makes editing a flow a first-class action, so this stopped being
a rare case the moment raw editing existed. A run written before snapshots has none, and falls back
to the current graph exactly as it did before.

**And a run whose flow has since changed says so in the selector** — `flow edited since`, from
§11.2's `flowChanged`. The graph it opens into is that older flow's, which is otherwise
indistinguishable from the current one in a list of timestamps. Only a definite change is marked:
`flowChanged` is three-valued, and a run that predates the digest is *unknown*, not unchanged.

The same snapshot fixes a quieter failure in §9. `readRun` asks which steps have captures, and the
ids it asks about used to come from today's graph — so a renamed step's captures became unreachable,
since 001 §14.5's directory name is a lossy encoding that cannot be inverted. With a snapshot the
reader asks about the ids the run actually had.

**The other unit in this history is the suite**, and it is the one a rerun selects from. §11.2's
`listSuites` answers which invocations have run in a scope and what each of them selected — from 001
§14.5's `suite.json` where a host wrote one, and from the run directories inside where none exists.
It is a separate reader from `listRuns` rather than a mode of it because the two answer different
questions of the same directory: the selector wants runs of *one flow*, and a rerun wants the
*roster* of one invocation.

**A rebuilt roster (`partial`) can only under-count the flows that did not pass**, because the thing
a roster made of run directories structurally cannot name is a flow that never opened one. Every
single-flow run the app makes produces exactly such a suite, so this is the ordinary state of a
history the app alone wrote, not a degraded one — and §4.1 offers it on the same terms for that
reason.

**A retry is a new suite that records the one it re-ran, in `retryOf`.** It never edits the suite it
retried, for the reason nothing in this history is ever edited: a suite is the record of an
invocation, and re-running part of one is a second invocation. Without the back-pointer, a retry and
an unrelated invocation that happened to select the same flows would be indistinguishable in a list
of timestamps — which is the pair somebody scrolling this history is most likely to be trying to
tell apart.

**One suite runs at a time, and each of its flows reports itself on the per-flow stream unchanged.**
A flow run by a suite lands in its own tab exactly as a single run does — the same events, the same
folding, the same graph — and the suite stream beside it (§11.3) carries only the roster and its
progress. That is this section's own rule applied one level up: a second, weaker viewer of a run is
what makes two views of it drift, and a suite is not a reason to build one. The sidebar's `done /
total` is a count of the roster, not a view of any run in it.

**A cancelled suite is remembered on the renderer's side**, because `suite:end` reports a suite that
was stopped and one that ran out of flows identically, and the side that asked for the stop is the
only one that knows which happened. What is on disk is not in doubt: the flows a cancel never
reached are written into the roster as `cancelled` rather than left out of it — a cancelled suite is
precisely the one somebody re-runs next, and a roster that quietly omitted its untouched flows would
offer a retry of less than was stopped.

**A suite has a tab of its own, and it shows the roster — not the runs.** The rule above stands: no
second view of a *run* is built. What had no surface was the suite itself, whose results were spread
over §4.1's count, 003 §4's strip and one tab per flow. The suite tab (`flow-suite`, [§12](#12-fork-isolation))
is keyed on the suite's directory and holds:

- the suite's start, duration, exit code and `origin`, and a count of its flows per outcome;
- one row per roster line: name and id, outcome, attempt, `flaky`, and — read from that run's own
  `summary.json` — its step counts and duration;
- `Open run` on every row that has a `runDir`, and `no run` on a row that has none. A flow that
  failed validation or was skipped never opened a run directory (001 §14.5), and this is the only
  surface that shows it;
- `retryOf` as a link to the suite it re-ran, when that suite is still listed;
- a selector over the other suites of the same root, as the run selector is for runs;
- a note on a `partial` roster, because a roster rebuilt from run directories can only under-count.

Nothing is derived that the engine reports (002-C R4): the one figure computed is the count per
outcome, which is a count of the rows on screen. The tab opens from **`Suite results`** in the section
header's menu, for the newest suite across the scopes shown — the same suite §4.1's rerun selects from.
That suite is looked up again when a suite ends **and when a single run ends**: a flow run on its
own writes a suite directory too (001 §14.5), and no suite event says so.

**A row opens its run where the flow is.** When the roster line names a flow this scope lists, the
run opens into that flow's own tab, as any stored run does. When it does not — the flow was deleted,
or the suite was made on another machine — the run opens in a **run tab** (`flow-run`), keyed on the
run's directory: §5's graph drawn from the description the run recorded (001 §14.5), §8.3's strip and
§9's pane, and nothing that acts on a file. There is no editor, run control or run selector, because
there is no flow here for them to act on. A run that recorded no description says so instead of
drawing an empty graph: the flow tab falls back on the current file, and this tab has none.

**A run or a suite opens from wherever it is on disk.** `Open run from folder…`, in the same menu,
opens the system's directory dialog; what was picked is classified by the main process (§11.3):

| Picked | Opens |
|---|---|
| a run directory (it holds `run.json`) | that run, in a run tab |
| a suite directory (a direct child of a `.bruno-runs`) | that suite, in a suite tab |
| a `.bruno-runs` directory, or the folder holding one | its newest suite |
| anything else | nothing, with a message naming what to pick |

**The opened location is a root of its own, not an exception to containment.** §11.2 requires a
`scopeRoot` and refuses a `dir` outside `<scopeRoot>/.bruno-runs`; nothing in that rule says the root
must be a workspace. So the root of an opened directory is whatever holds the `.bruno-runs` it is
in, and it is then read by the same handlers under the same check as a local run. A record tab
carries only its directory, and both sides read the root back out of that path by the same rule.

That is also the limit: a run directory copied out *without* its `.bruno-runs` parent has no root to
be contained in, and is refused. The layout is 001 §14.5's directory format as it is written — a
capture is moved by copying the `.bruno-runs` directory, or a suite directory with that parent kept.

**Record tabs are not restored with the session.** They live in the active workspace's strip, and
§4.2's snapshot writes only the tabs of flows it knows. A capture is a thing that may not be there
tomorrow, and a restored tab onto a missing directory is an error the reader did not ask for.

**None of this adds an upstream file to §12.1's manifest.** The two tab types register through the
fork's tab registry, the handler is in the fork-owned `ipc/flow/`, and the dialog is upstream's
existing `renderer:browse-directory` channel, called and not edited.

---

## 11. The engine boundary

001 §13.2 exposes `runFlow` and `validateFlow`. Neither returns a graph and neither reads a capture,
so this spec adds two read-only entry points to that contract. Both belong in `@bruno-max/flow` for
the reason 001 §13.1 gives for everything else in it: a renderer that parsed `.flow.yml` would
re-implement 001 §9.1's implicit-sequence and join rules, and the app would then be able to draw a
graph the CLI does not execute.

### 11.1 `describeFlow`

```ts
declare function describeFlow(options: DescribeOptions): Promise<FlowDescription>;

type DescribeOptions = {
  entry: string;
  scope: { workspaceRoot: string; collectionRoot?: string };
  ports: { readFile: ReadFile; readSpec: ReadSpec };
};

type FlowDescription = {
  id: string;                          // path relative to the scope root (001 §5.2)
  name: string;                        // meta.name, or the filename
  isLibrary: boolean;                  // meta.library: true (001 §12.5)
  params: { name: string; required: boolean; default?: unknown; secret: boolean }[];
  vars: { name: string; expression: string }[];        // §5.6; the expression, not the resolved
                                                       // value — 001 §7.3 resolves per iteration
  exports: { name: string; source: string }[];         // §5.6; the exports: a library hands back
                                                       // (001 §12.1), as the reference the file
                                                       // declares
  apis: { alias: string; color?: string }[];   // the apis: bindings in file order, each with 001
                                               // §6.2's colour where it declares one. What the file
                                               // declares, called or not — §5.1 decides which of
                                               // them the drawing spends a colour on
  dataset?: { source: string; parallel: number };
  nodes: FlowNode[];
  edges: FlowEdge[];
  slots: {
    name: string;
    writers: string[];                                 // §5.4's lane: who participates
    writes: { step: string; output: string }[];        // §5.6: declaration order, for a slot's value
    readers: string[];
  }[];
  stages: { name: string; from: string; rank: number }[];   // §5.5; the drawable ones (001 §5.5)
  diagnostics: Diagnostic[];           // the same set validateFlow returns
};

type FlowNode = {
  id: string;                          // sub-flow internals namespaced: "auth/login"
  name?: string;
  meta?: Record<string, unknown>;      // 001 §5.3's step `meta:`, verbatim — what a report keys the
                                       // step by. Absent when the step declares none
  kind: 'operation' | 'subflow';
  operation?: { api: string; method: string; path: string; operationId?: string };
  uses?: string;                       // sub-flow path, when kind is 'subflow'
  exports?: { name: string; source: string }[];
                                       // the library's exports: as it declares them (001 §12.1) —
                                       // what a caller reads as steps.<id>.<name> — on a subflow
                                       // node whose target could be read; absent where it could not
  parent?: string;                     // the uses: node this internal step belongs to
  rank: number;                        // longest path from a root — see below
  outputs: string[];                   // declared output names (001 §8.1, §8.5)
  outputOrigins?: Record<string, 'inline' | 'collection' | 'workspace'>;
                                       // where each of `outputs` was declared — the step's own
                                       // block, or 001 §8.5's collection or workspace connector
                                       // file. Present only when at least one came from a connector
                                       // file, so §5.1's `⧉` marker has something to key on and the
                                       // common all-inline node carries nothing extra
  pre: string[];                       // 001 §8.7's computed names. Their own list rather than part
                                       // of `outputs`: those are what other steps can read, and
                                       // these are readable by nobody. A value promoted with
                                       // `from: pre` is in both
  markers: {
    conditional: boolean;              // when: (001 §9.3)
    retryMaxAttempts?: number;         // retry: (001 §11.1)
    allowsErrorStatus: boolean;        // failOnStatusCode: false (001 §10.3)
    usesSharedSlot: boolean;           // (001 §9.1)
    computesValues: boolean;           // pre: (001 §8.7) — §5.1's strip down the node's left edge
  };
  position: { line: number; column: number };
};

type FlowEdge = {
  from: string;
  to: string;
  kind: 'sequence' | 'depends' | 'data' | 'slot-write' | 'slot-read';
  status?: StepResult['status'][];     // depends edges, when not the default [success]
  join?: 'all' | 'any';                // depends edges
  output?: string;                     // data edges: the connector's name
  declared?: boolean;                  // data edges: false for raw .body access (001 §8.3)
  slot?: string;                       // slot edges
};
```

**`kind: 'sequence'` is how an implicit edge is distinguished from a declared one.** The renderer
cannot infer it — both are ordinary parent-child relationships by the time the graph exists — and
§5.3 makes the distinction the most useful thing the drawing communicates.

**`rank` is the engine's; pixels are the renderer's.** Longest-path ranking is a fact about the
resolved DAG and needs the same knowledge `runFlow` has, so computing it in the renderer would be a
second implementation of the scheduling order. Turning ranks into coordinates is presentation and
stays in fork UI code.

**A sub-flow's internals are ranked within their own flow, not continued from the caller's.** Its
first step is rank 0. §5.4 draws the expansion as its own graph inline after the container node,
so those ranks are the ones that picture needs; continuing the caller's numbering would make a
sub-flow's layout depend on how deep in the parent it happened to be invoked, and the same library
flow would draw differently in two callers. The `parent` field is what relates the two.

**Positions are why this returns more than a graph.** §6 anchors diagnostics into the document view,
and a `Diagnostic` already carries `line`/`column` (001 §13.2). `FlowNode.position` extends the same
idea to selection: clicking a node scrolls the document to its step.

`describeFlow` never dispatches and never reads state. It resolves operations against the bound
OpenAPI documents, which means it can fail the same way `validateFlow` does — hence `diagnostics` on
the result rather than a thrown error. A flow with errors still returns whatever nodes and edges
could be built, because §6 requires a broken flow to open.

### 11.2 Reading runs

```ts
declare function listRuns(options: ListRunsOptions): Promise<RunIndexEntry[]>;
declare function readRun(options: ReadRunOptions): Promise<StoredRun>;
declare function readCapture(options: ReadCaptureOptions): Promise<StepCapture>;
declare function listSuites(options: ListSuitesOptions): Promise<SuiteIndexEntry[]>;
declare function readSuite(options: ReadSuiteOptions): Promise<SuiteIndexEntry>;

type ListRunsOptions = {
  scopeRoot: string;                   // where .bruno-runs/ lives (001 §14.5)
  flow?: string;                       // filter to one flow
  ports: { readFile: ReadFile; listDirectory: ListDirectory };
};

type RunIndexEntry = {
  runId: string;                       // from run.json — see §10 and §11.4
  dir: string;
  origin?: RunOrigin;                  // from run.json — §8.4's badge, without opening the run
  suite?: string;                      // basename of the suite directory this run sits in (001 §14.5)
  flow: string;                        // from run.json, so the filter works on unfinished runs
  startedAt: string;                   // from run.json
  state: 'complete' | 'running' | 'interrupted';
  status?: RunResult['status'];        // 001 §14.6's vocabulary, only when state is 'complete'
  summary?: RunResult['summary'];      // likewise — both come from summary.json
  flowChanged?: boolean;               // run.json's flowHash vs the flow now; undefined = unknown
};

type ReadRunOptions = {
  dir: string;                         // a run directory, from `listRuns`
  scopeRoot: string;                   // where .bruno-runs/ lives; `dir` must sit inside it — see below
  stepIds?: string[];                  // which ids to ask about — see below
  iteration?: number;                  // which iteration's captures, for a dataset flow
  ports: { readFile: ReadFile; listDirectory: ListDirectory };
};

type StoredRun = RunIndexEntry & {
  result?: RunResult;                  // summary.json — absent on a running or interrupted run
  capturedSteps: string[];             // the steps with a capture — see below
  description?: FlowDescription;       // flow.json — the graph this run executed (001 §14.5)
  source?: string;                     // flow.yml — its text at run time
  params?: Record<string, unknown>;    // inputs.json — 001 §12.5's params, secrets already masked
  vars?: Record<number, Record<string, unknown>>;  // likewise, keyed by iteration (§5.6)
};

type ReadCaptureOptions = {
  dir: string;
  scopeRoot: string;                   // as on ReadRunOptions
  stepId: string;
  iteration?: number;
  loopIteration?: number;              // `loop.index`, for an attempt of a step with `loop:` (006 §8)
  attempt: number;
  ports: { readFile: ReadFile };
};

type ListSuitesOptions = {
  scopeRoot: string;                   // where .bruno-runs/ lives, and what 001 §5.2 measures an id from
  ports: { readFile: ReadFile; listDirectory: ListDirectory };
};

type ReadSuiteOptions = ListSuitesOptions & {
  dir: string;                         // a suite directory, from `listSuites` or named by a user
};

type SuiteIndexEntry = {
  dir: string;                         // absolute, the way `listRuns` reports a run's
  suiteId?: string;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number;                   // 001 §14.2's code the invocation exited with
  origin?: RunOrigin;
  retryOf?: string;                    // basename of the suite this one re-ran (001 §14.2)
  flows: SuiteFlowRecord[];            // 001 §14.5's roster line: identity, outcome, runDir, attempt, flaky
  partial?: boolean;                   // the roster was rebuilt — see below
};

type StepCapture = {
  stepId: string;                      // namespaced for sub-flow internals (001 §14.5)
  iteration: number;
  attempt: number;                     // 1-based, matching 001 §11.1's numbering
  startedAt: string;
  durationMs: number;                  // the request's, net of 004 §6.2's pacing
  rateLimitWaitMs?: number;            // what this attempt waited at the API's bucket (004 §7)
  request?: CapturedRequest;           // absent when nothing was sent — see below
  response?: CapturedResponse;         // absent on a transport error or an aborted attempt
  assertions: StepResult['assertions'];         // 001 §13.2, as recorded for this attempt
  validation?: StepResult['validation'];        // 001 §10.1's automatic checks
};

type CapturedRequest = {
  method: string;
  url: string;                         // as sent — resolved, query string included
  headers: Record<string, string>;
  body?: CapturedBody;
};

type CapturedResponse = {
  status: number;
  statusText?: string;
  headers: Record<string, string | string[]>;
  body?: CapturedBody;
  responseTimeMs: number;
};

type CapturedBody =
  | { kind: 'text';      contentType?: string; text: string }
  | { kind: 'binary';    contentType?: string; byteLength: number; file: string }
  | { kind: 'upload';    sourcePath: string; filename: string;
                         contentType: string; byteLength: number }   // by reference (001 §7.5)
  | { kind: 'multipart'; parts: CapturedPart[] };

type CapturedPart =
  | { name: string; kind: 'field'; value: string; contentType?: string }
  | { name: string; kind: 'file';  sourcePath: string; filename: string;
      contentType: string; byteLength: number };                    // by reference (001 §7.5)
```

**A `StepCapture` is one attempt, not one step.** `ReadCaptureOptions` already takes an `attempt`,
and 001 §14.5 captures each retry separately because "a step that polled ten times records ten
attempts, which is usually the only way to see what changed between them." §9's attempt chooser is one
call to this function per attempt, and a step-shaped return would have to carry all ten payloads to
answer a question about one.

**It is self-describing, and that is what makes an interrupted run readable.** §10 opens a run with
no `summary.json` and renders "the step directories that exist" — so for that run there is no
step-level record anywhere, and an attempt capture carrying only a request and a response would
render as a call with no verdict. Carrying this attempt's own `assertions` and `validation` is what
001 §14.5 already commits to ("the assertion and schema-validation outcomes"), and it is why 001-C
R4g2 can require that an interrupted run's existing captures parse.

**The step's final outcome is not here; it is in `summary.json`.** A step's `status`, `reason` and
declared `outputs` describe the step, not an attempt of it — a poll that settles on attempt 3 has one
outcome and three captures, and copying the outcome into each would let the copies disagree. 001
§14.5's `summary.json` "carries the outcome", which is `RunResult` (001 §13.2); reading it gives §10
every node state without opening a single attempt file. This is a reading of 001 rather than an
addition to it, and it is the reason a skipped step needs no capture at all: 001 §14.5 says such a
step records "their status and skip reason; no request was made, so there is nothing else to store",
and both of those fields live in the summary.

**`request` and `response` are independently optional**, because 001 has three shapes that produce
neither or only one: a step failing `validateRequest` never dispatches (§10.1), a transport error
returns no response (§11.2), and an attempt aborted by `maxDuration` or a cancel (§11.3) has a
request and nothing back. A type requiring both would make the engine synthesize an empty response
for the exact cases §9's step pane most needs to describe honestly.

**`CapturedBody` is the untruncated payload — the `preview` / `truncated` / `originalSize` fields in
001 §14.5's JSON example are the *reporter's* inline copy and do not appear here.** That example sits
under "Storage is split", and the split is precisely that reporters carry a capped preview while the
artifact directory holds the whole thing. A reader who assumed `readCapture` returns the preview
shape would build §9's Response tab against a truncated body and a path it would then have to resolve
itself.

Textual bodies — JSON included — are stored as `text` rather than as a parsed value, so what the pane
shows is what crossed the wire rather than a re-serialization of it. `binary` names a sibling file
because 001 §14.5 writes binary payloads out "with an appropriate extension" and never previews them;
`file` is that artifact's name, resolved against the same `dir` the options carry.

**`upload` and `binary` are not the same case, and only responses ever produce the second.** A
request's binary body is always a file source (001 §7.5's `bodyFile:` and `!file` bodies), so 001
§14.5's capture-by-reference rule applies to it exactly as it does to a multipart file part — the
content is already in the repository, and naming the fixture is the more useful record. Folding both
into `binary` would either copy every upload into every run's artifact or leave a `file` field
pointing at a sibling that was deliberately never written.

`CapturedPart` mirrors 001 §13.2's `MultipartPart` with one field swapped: `bytes` becomes
`sourcePath` plus `byteLength`. That is 001 §14.5's capture-by-reference rule expressed in the type —
an upload's content is already in the repository, and copying it in would put the fixture corpus in
every CI artifact.

**Redaction has already been applied** (001 §14.4, §14.5), so nothing reading a `StepCapture` filters
anything, and nothing in the app unmasks what the engine already filtered (§9).

**`ListDirectory` is a new port**, added to 001 §13.2's `ExecuteRequest` / `ReadFile` / `Clock` set,
and it exists for the same reason they do: the engine stays free of `fs`, each host keeps its own
path handling, and conformance scenarios supply a run directory in memory rather than on disk. It is
also what lets 001 §7.4's scope-root containment be enforced by the engine for history reads exactly
as it is for fixture reads — a run directory outside the scope root is refused before the port is
called.

**Both history reads carry `scopeRoot` beside `dir`, and the engine refuses a `dir` outside
`<scopeRoot>/.bruno-runs` before any port is called.** The field is required rather than optional
because an optional root is a check a caller can decline, and the caller being guarded against is
this renderer: it names `dir` across IPC, and nothing on main's side can tell a value copied from
`listRuns` from one a compromised page assembled. The bound is the capture root rather than the
scope root — tighter than the sentence above — because `readCapture` reads
`<dir>/<step>/attempt-N.json`, and a `dir` pointing anywhere else inside the scope would read
whatever JSON sits there. The check is containment, not membership (§12.1's rule for suites): it
says the directory resolves inside the root it was sent with, and cannot say the root is one the
app has open. `readSuite` is deliberately outside this rule: its `dir` is one the CLI's own user
typed after `--retry-failed`, and 001 §14.1's `--capture-dir` can legitimately put a suite outside
the scope entirely — the renderer never names a suite directory.

**`readRun` is the index/detail split.** `listRuns` answers "which runs are there" and must stay
cheap enough to build a selector from — it reads two small files per directory and reports counts.
Opening one run needs every step's outcome, which is the `iterations[].steps[]` that `summary.json`
already holds, and putting that in `RunIndexEntry` would make listing twenty runs parse twenty full
result sets to render twenty rows.

It is a separate entry point rather than a flag on `listRuns` because the two return different
shapes and §10 calls them at different moments — the selector on open, the reader on selection.

**`listSuites` and `readSuite` are that same split one level up**, over 001 §14.5's suite
directories: which invocations ran here, and the roster of one named directory. `listSuites` orders
newest first by `startedAt` — the field, not the directory name, for the reason `listRuns` does: the
name carries a truncated timestamp, so two suites started in the same second would sort by their id
suffix. A capture root that does not exist yet is an empty list, again matching `listRuns`, because
a scope nobody has run anything in is the ordinary state rather than an error. `readSuite` *throws*
for a directory that is neither, exactly as `readRun` does and for the same reason: a caller naming
a specific directory has named something, and answering a mistyped path with an empty roster would
report it as an invocation that ran nothing.

**Both return the same shape**, so a listing and a reader can never describe the same suite
differently — the drift 001 §13.2 keeps every path computation in one place to prevent. That shape
is 001 §14.5's `SuiteManifest` with the three fields a rebuilt roster cannot know made optional,
plus where the suite lives and whether it is the whole story. Promising a `suiteId`, a `finishedAt`
and an `exitCode` for every suite would force the reader to invent them for the suites that have
none, which is most of the app's own history.

**A suite with no `suite.json` has its roster rebuilt from the run directories inside it.** This is
not a legacy path: every single-flow run mints a suite of one and writes no manifest (001 §14.5), so
it is what an app-only history is made of. The rebuild reads each run's `run.json` for the flow and
the time and its `summary.json` for the outcome, and names the flow from that run's own `flow.yml`
snapshot, falling back to the file's stem — so a rebuilt line names a flow exactly as a written
roster would, which is what lets a rerun match the two. A run with no `summary.json` is *interrupted*
(§10) and is left out of the roster rather than being called `cancelled`: nobody recorded an outcome
for it, and a rerun that re-ran it would be acting on a guess. It still dates the suite. A directory
holding no readable `run.json` at all is not listed, because nothing in it is attributable to a flow
and nothing in it dates the suite either.

Every rebuilt entry sets `partial`. A roster assembled from run directories cannot name a flow that
never opened one — 001 §14.5's whole argument for the file — so the difference between it and a
written roster is invisible in the result unless the result says so.

`capturedSteps` is what makes §10's interrupted run render. A run that died before writing
`summary.json` has no `StepResult` for anything, so the only evidence of what happened is which step
directories exist; knowing them lets the graph show those steps as having run and the rest as
never-started, without claiming an outcome for any of them. On a complete run it is redundant with
`result`, and returning it anyway keeps one shape for both cases rather than making every consumer
branch on which fields are present.

**`stepIds` is an input rather than something the reader discovers, because 001 §14.5's directory
name is a lossy encoding of the step id.** A sub-flow's id nests one directory per segment, a
reserved Windows device name takes a suffix, and a segment over the cap is truncated to a hash — so
a path on disk does not invert to the id that produced it, and walking the tree would answer
confidently and sometimes wrongly. The caller already holds the ids it cares about — the graph
`describeFlow` returned — so the decidable question is which of *those* have a capture, and the
id-to-segment mapping stays in the engine, where §14.5 puts every path computation.

That this reader **probes** rather than walks is also what lets the layout nest at all: `auth` and
`auth/login` are asked for separately and each resolves to its own path, so a container step being a
directory's parent costs nothing. 001 §14.5 records the converse — that flattening `auth/login` to
`auth__login` collides with a legal top-level step of that name — which is the ambiguity this
paragraph used to describe as unavoidable.

**`params` and `vars` are absent rather than empty when a run did not record them**, and the
distinction is `flowChanged`'s: absent is *unknown*, not "none were supplied", and §5.6 draws no
panel at all for such a run rather than an empty one, which would be a claim. A run recorded before
001 §14.5's `inputs.json` existed has neither. An interrupted run has its `params` and no `vars` —
the params are written at run start precisely so a run that never finished still says what it was
started with, and the vars do not exist until the run resolves them.

They arrive here rather than through `result` for that reason: an interrupted run has no
`summary.json` and is exactly the run whose inputs a reader is trying to reconstruct. `vars` is keyed
by iteration because §7.3 resolves them per row — under a `dataset:` every iteration resolves its own
`{{$guid}}`, and one map for the run would report the last row's as though it had been all of them.

**A run's own snapshot supersedes that input.** 001 §14.5's `flow.json` holds the graph the run
executed, so its node ids are the ids that could have captures — and they are the right ones to ask
about, because the caller's list is *today's* graph and a step renamed since would leave its captures
unreachable. `stepIds` stays the fallback for runs written before snapshots; the argument above is
why it exists at all, not an argument for preferring it when the run knows better.

The capture layout is a 001 contract (§14.5). A parser in the renderer would be a second reader of a
format the CLI writes, and the two would drift the first time the layout gained a field — the same
argument 001 §13.1 makes about request dispatch, applied to the artifact.

### 11.3 The IPC surface

Every channel the feature uses. The invokes are listed in the order `registerFlowIpc` registers them;
the four `main:` pushes follow.

| Channel | Direction | Purpose |
|---|---|---|
| `renderer:flow-describe` | invoke | `describeFlow` for one flow, or for draft text (§4.3) |
| `renderer:flow-read-source` | invoke | One editable file's text — §4.3's flow, §4.5's script, §4.6's fixture. Refuses a file that is not text |
| `renderer:flow-write-source` | invoke | Write one of those files back |
| `renderer:flow-run` | invoke | Start a run; resolves with the `runId` |
| `renderer:flow-cancel` | invoke | Abort a run by `runId` |
| `renderer:flow-run-suite` | invoke | Run a selection of flows sequentially into one suite directory; resolves as soon as that directory is named |
| `renderer:flow-cancel-suite` | invoke | Abort a suite by `suiteId` — the flow in flight stops, the rest never start |
| `renderer:flow-list-runs` | invoke | `listRuns` for a scope |
| `renderer:flow-list-suites` | invoke | `listSuites` for a scope — the roster §4.1's rerun is selected from |
| `renderer:flow-read-run` | invoke | One stored run's results |
| `renderer:flow-read-capture` | invoke | One step attempt's capture |
| `renderer:flow-locate-run` | invoke | What a picked directory is in 001 §14.5's layout — `{ kind: 'suite' \| 'run', dir, scopeRoot }` — or a rejection naming what to pick (§10) |
| `renderer:flow-folder` | invoke | A scope's `flows/` path, joined main-side — the location §4.1c's form opens on |
| `renderer:flow-create` | invoke | Write a new flow from `{ directory, filename, properties, apis }`, refusing a name already taken (§4.1c). The renderer sends the form's answers; main calls the engine's `writeNewFlowDocument` (001 §13.2) and writes what it returns — the format has one author, and a host assembling the document out of strings would be a second |
| `renderer:flow-duplicate` | invoke | Copy one flow's document under a new `meta:` and name (§4.7) |
| `renderer:flow-read-properties` | invoke | One flow's `meta:` and filename, for §4.4's dialog |
| `renderer:flow-update-properties` | invoke | Write that `meta:` back, renaming the file if its name changed (§4.4) |
| `renderer:flow-rename-script` | invoke | Rename a script within `flows/scripts/` (§4.5) |
| `renderer:flow-watch-scope` | invoke | Start watching a scope's `flows/`; resolves with what is already there |
| `renderer:flow-list-folders` | invoke | The directories already under a scope's `flows/` (§4.1d) |
| `renderer:flow-create-folder` | invoke | Make one empty folder inside a scope's `flows/` (§4.1d) |
| `renderer:flow-move` | invoke | Move one listed file into another folder of its bucket, and rewrite a moved flow's relative paths (§4.1d) |
| `renderer:flow-reveal` | invoke | Show a file or folder inside a scope's `flows/` in the platform's file manager (§4.1d) |
| `renderer:flow-unwatch-scope` | invoke | Stop watching a scope |
| `main:flow-run-event` | send | A batch of `FlowEvent`s (§8.1) |
| `main:flow-suite-event` | send | One suite-level event: the roster, a flow starting or ending in it, the suite ending |
| `main:flow-request-log-batch` | send | A batch of requests the dispatch port sent (§8.5) |
| `main:flow-tree-updated` | send | Watcher: a flow, script or fixture added, changed or removed |
| `main:flow-dependency-changed` | send | Watcher: a file no row stands for, that a flow's diagnostics may come from |
| `main:flow-folder-updated` | send | Watcher: a folder under `flows/` added or removed (§4.1d) |

**The five channels that write are separate calls rather than one `renderer:flow-write`.** Each
carries a guard the others do not: `flow-write-source` a path that is a flow, a script under
`flows/scripts/` or a fixture under `flows/fixtures/`; `flow-create` a filename `scanFlows` will match
and a `wx` that refuses to overwrite; `flow-duplicate` both of those over a source read from scope;
`flow-update-properties` a rename that refuses to land on a file already there; `flow-rename-script`
that same rename confined to the directory that makes a `.js` listed at all. One channel taking a mode
would put every one of those behind a branch on an argument the renderer chooses.

**The renderer says which scopes to watch**, because it is the side that knows which workspaces and
collections are open — main learns a workspace path as an IPC argument and holds no list of its own
(§7.2 makes the same observation about environments). This is how API Specs already work: the
renderer calls `renderer:open-api-spec-file` per file and each call starts a watcher
(`bruno-electron/src/ipc/apiSpec.js:123`). Flows watch a *directory* per scope rather than a file
per artifact, since §4.1 requires a flow that appears on disk to appear in the sidebar without
anyone having opened it.

`renderer:flow-watch-scope` resolves with the flows already present rather than relying on the
watcher's initial `add` burst. Both would work — chokidar's `ignoreInitial: false` emits one `add`
per existing file — but a slice that can populate from the call it made has a defined moment at
which the section is complete, and one that only accumulates pushes never knows whether it is still
loading or simply empty.

All of it is registered by `registerFlowIpc` in a new `bruno-electron/src/ipc/flow/` — the single
`require('./ipc/flow')` + call that 001 §13.4 already claims in `bruno-electron/src/index.js`.
`preload.js` passes any channel through with no allowlist, so none of these needs an upstream edit.

**That missing allowlist is why §4.3's three channels validate their own path.** They are the only
ones that name a file the *user* chose rather than one the engine or the watcher produced, and two
rules make them safe to expose: the target is a `.flow.yml`, and it resolves inside the scope named
in the same call. The second is not decorative — without it a scope root constrains nothing, since
`../../elsewhere/x.flow.yml` satisfies the extension and reaches anywhere on disk. Containment is
tested by resolving the path and asking `path.relative`, not by comparing prefixes, because
`/workspace-two` starts with `/workspace` as a string.

**`renderer:flow-describe` takes an optional `content`,** and when it is given, the *port* is
overlaid rather than the engine being told about drafts: `readFile` answers the entry from memory and
everything else — sub-flows, OpenAPI documents — from disk exactly as before. `describeFlow` is
unchanged and cannot tell the difference, which is what keeps "the graph you are editing" and "the
graph that will run" the same computation.

The main process owns the `AbortController` per `runId`, assembles `RunOptions.variables` from the
tiers the renderer sends (§7.2), and supplies the seven ports. The renderer holds no engine state
beyond what the slice folds from events.

#### The payloads

Channel *names* are useless as a contract without the arguments that go with them, and two
independent implementers — the renderer and the e2e suite — read this table. Every payload is
structured-clone-safe, per the same rule §8.1 puts on events.

```ts
type FlowScope = { workspaceRoot: string; collectionRoot?: string };

// renderer:flow-describe  ->  FlowDescription (§11.1)
type DescribeRequest = {
  entry: string;
  scope: FlowScope;
  /** §4.3's draft. Given, the `readFile` port is overlaid so the entry is answered from memory and
   *  everything else — sub-flows, OpenAPI documents — from disk exactly as before. */
  content?: string;
};

// renderer:flow-run  ->  { runId: string }
type RunRequest = {
  entry: string;
  scope: FlowScope;
  tiers: {
    globalEnvironment?: BrunoEnvironment;   // the app's active global/workspace environment
    collectionVars?: EnvironmentVariable[]; // collection.root.request.vars.req
    environment?: BrunoEnvironment;         // the collection's active environment
    envVarOverrides?: Record<string, string>;
  };
  params?: Record<string, unknown>;
  overrides?: {
    concurrency?: number;
    dataset?: string;
    capture?: { enabled?: boolean };
  };
};

// The shapes the renderer already holds and already sends to `send-http-request`.
type BrunoEnvironment = { name: string; variables: EnvironmentVariable[] };
type EnvironmentVariable = { name: string; value: unknown; enabled: boolean; secret?: boolean };

// renderer:flow-cancel  ->  boolean (false when the runId is not executing here)
type CancelRequest = { runId: string };

// renderer:flow-run-suite  ->  { suiteId: string; dir: string }, as soon as the directory is named
type RunSuiteRequest = {
  /** Minted by the renderer, so it can name the stream before the first event arrives. */
  suiteId: string;
  /** The suite's own — whose capture root holds the directory, and whose roster is written there. */
  scope: FlowScope;
  /** In the order they run. `params` is per flow, since §12.5 declares them per flow; `scope`
   *  defaults to the suite's, and a §4.1b selection spanning two scopes sends one per entry. */
  flows: { entry: string; scope?: FlowScope; params?: Record<string, unknown> }[];
  tiers: RunRequest['tiers'];
  overrides?: RunRequest['overrides'];
  /** Basename of the source suite's directory, when this is a retry (001 §14.2). */
  retryOf?: string;
};

// renderer:flow-cancel-suite  ->  boolean (false when the suiteId is not executing here)
type CancelSuiteRequest = { suiteId: string };

// renderer:flow-list-runs  ->  RunIndexEntry[] (§11.2)
type ListRunsRequest = { scopeRoot: string; flow?: string };

// renderer:flow-list-suites  ->  SuiteIndexEntry[] (§11.2)
type ListSuitesRequest = { scopeRoot: string };

// renderer:flow-watch-scope    ->  FlowTreeEntry[], the flows already on disk
// renderer:flow-unwatch-scope  ->  void
// renderer:flow-list-folders   ->  FlowFolderEntry[], the folders already on disk (§4.1d)
type WatchScopeRequest = FlowScope;

// renderer:flow-create-folder  ->  string, the new folder's path (§4.1d)
type CreateFolderRequest = { scope: FlowScope; parent: string; name: string };

// renderer:flow-move  ->  string, where the file is now (§4.1d)
type MoveRequest = { entry: string; scope: FlowScope; directory: string };

// renderer:flow-reveal  ->  void (§4.1d)
type RevealRequest = { scope: FlowScope; pathname: string };

// renderer:flow-read-run  ->  StoredRun (§11.2)
type ReadRunRequest = {
  dir: string;
  scopeRoot: string;                   // the scope that owns the flow — §11.2's containment
  /** Which ids to ask about (§11.2). 001 §14.5's directory name is a lossy encoding of a step id and
   *  cannot be inverted, so the caller names the ids it holds and the engine answers which of them
   *  have a capture. A run that recorded a snapshot answers from its own ids instead. */
  stepIds?: string[];
};

// renderer:flow-read-capture  ->  StepCapture (§11.2)
type ReadCaptureRequest = {
  dir: string; scopeRoot: string; stepId: string; iteration?: number; loopIteration?: number; attempt: number;
};

// renderer:flow-locate-run  ->  LocatedRun (§10)
type LocateRunRequest = { pathname: string };
type LocatedRun = { kind: 'suite' | 'run'; dir: string; scopeRoot: string };

// main:flow-run-event
type RunEventBatch = { runId: string; events: FlowEvent[] };

// main:flow-suite-event — one at a time and unbatched, unlike the run events above: a suite emits
// two events per flow where a run emits one per attempt, so there is no storm to coalesce.
type SuiteEventMessage = { suiteId: string; event: SuiteEvent };
type SuiteEvent =
  | { type: 'suite:start'; startedAt: string; flows: { entry: string; id: string; name: string }[] }
  | { type: 'suite:flow-start'; entry: string; runId: string }
  | { type: 'suite:flow-end'; entry: string; outcome: FlowOutcome; runId?: string }
  | { type: 'suite:end'; finishedAt: string; exitCode: number; dir: string };

// main:flow-request-log-batch — §8.5. Batched across runs, unlike the events above: the panel is
// chronological rather than per-run, and two concurrent runs belong interleaved in it.
type RequestLogBatch = { requests: RequestLog[] };
type RequestLog = {
  runId: string;
  stepId: string;
  iteration: number;
  attempt: number;
  /** Absent for a workspace-scoped flow; the renderer then resolves the workspace's scratch collection. */
  collectionRoot?: string;
  workspaceRoot: string;
  /** When the request was sent. */
  timestamp: number;
  request: { url: string; method: string; headers: Record<string, string>; data: string | null };
  response:
    | { error: string }
    | {
        status: number;
        statusText: string;
        headers: Record<string, string | string[]>;
        /** null past §8.5's size limit; `size` still reports what arrived. */
        data: unknown | null;
        dataBuffer: string | null;
        size: number;
        duration: number;
      };
};

// main:flow-tree-updated — two arguments, matching `main:apispec-tree-updated`
type FlowTreeEvent = 'addFile' | 'changeFile' | 'unlinkFile';
// `name` is the flow's `meta.name` and `library` its `meta.library`, each absent when the flow
// declares none or does not parse (§4.1); `terms` is what §4.1b matches it on. All three come from
// one cheap parse that resolves nothing, and none of the three appears on a script's or a fixture's
// entry — those are files rather than documents, and `script` / `fixture` is the whole of what the
// watcher says about one. The three kinds arrive on one channel and are told apart by the flag,
// which is why it is present-or-absent rather than false: a flow is the entry with neither.
type FlowTreeEntry = {
  pathname: string; filename: string; name?: string; library?: boolean; terms?: string[];
  script?: true; fixture?: true;
  workspaceRoot: string; collectionRoot?: string
};

// main:flow-dependency-changed — the path alone. There is no entry to carry: this is a file the
// sidebar has no row for, and §6 does the same thing whichever one it was.
type FlowDependencyChanged = string;

// main:flow-folder-updated — two arguments, like main:flow-tree-updated (§4.1d). Not `flows/`
// itself, and not `flows/scripts/` or `flows/fixtures/`, which the sidebar draws as labels.
type FlowFolderEvent = 'addDir' | 'unlinkDir';
type FlowFolderEntry = { pathname: string; workspaceRoot: string; collectionRoot?: string };
```

**A scope is a `FlowScope` on every channel that takes one**, so the sidebar, the describe call and
the run call all key on the same pair of paths. `ListRunsRequest.scopeRoot` is deliberately not one:
it names 001 §14.5's capture root, which `--capture-dir` can move outside the scope entirely.

**`tiers` carries whole variable entries, not flattened maps**, so `secret: true` survives the
crossing for 001 §14.4 and so main applies the same `getEnvVars` the request path applies. §7.2 is
where that direction is argued.

**`processEnv` is not in `tiers`.** The `.env` tier never belonged to the renderer: main reads
`<workspaceRoot>/.env` and `<collectionRoot>/.env` at run start and layers them over `process.env`,
which is `store/process-env.js`'s documented precedence and the two paths `scope` already carries. A
renderer that shipped `.env` contents over IPC would be sending main a copy of main's own disk.

Reading at run start rather than borrowing the dotenv watcher's cache is deliberate on two counts.
The cache is keyed by *collection uid* and reaches the workspace `.env` only through a collection,
so a workspace-scoped flow — which §7.2 says gets exactly the workspace `.env` — cannot be served
from it without widening an upstream module. And a run that reads the file it is about to run
against is the same thing `bru` does, which is one fewer way for the two hosts to disagree.

**`getEnvVars` appends a `__name__` key** for `bru.getEnvName()`; it is dropped before the tier
reaches the engine. It is Bruno's request-path convention rather than a variable an author declared,
and leaving it in would make `{{__name__}}` resolve in the app and not in `bru`.

**`terms` is indexed at watch time so that no cost falls on the typing path.** §4.1b filters a list
of strings the renderer already holds, which is what lets the box answer per keystroke over a
workspace's whole listing. The price is paid once per scope opened and again per file changed, and it
is not nothing: indexing roughly **triples** the watcher's parse cost, at 0.3–0.7 ms per flow —
200 flows of 3 steps went 53 ms to 117 ms, and of 8 steps 92 ms to 231 ms. That is the trade being
made, deliberately and unoptimised: a scope opens tens of milliseconds later once, in exchange for a
search that never reads a file. Collapsing the two parses `flowSearchTerms` performs (001 §13.2's
identity read, then the steps) is where the saving is if that ever stops being true.

**`main:flow-dependency-changed` is the second channel because the tree cannot carry these.** A
`flows/connectors.yml` (001 §8.5) and an OpenAPI document watched by path are files a flow's
diagnostics are derived from and that no row of the sidebar stands for; sending them as entries would
put files in a list of flows. The watcher also **follows the documents each flow's `apis:` binds**
(001 §6.2, read with `flowSpecSources`), because those normally sit outside the `flows/` directory it
watches — without that a flow reports the operations and fields of a document that has since been
fixed, and goes on doing so until the flow itself is touched. Remote documents are not followed:
`readSpec` fetches those and there is no file to watch. Paths are added to the watcher and never
removed until the scope closes — a binding disappears for as long as its `apis:` block is mid-edit,
and dropping the watch there would make it flicker exactly while the author is working.

**`main:flow-tree-updated` reports `unlinkFile`, which `apiSpecsWatcher` does not.** §4.1 requires a
flow to leave the sidebar when the file is deleted or a branch is switched, and the API-spec watcher
has no deletion path to copy — its watchers are per opened file rather than over a directory.

**`renderer:flow-cancel` resolves `false` rather than throwing on an unknown `runId`.** §10 and
`listRuns` both admit runs this process is not executing (a CLI run, or one from a previous launch),
and asking to cancel one is an ordinary race between the run ending and the click landing, not an
error worth a toast. `renderer:flow-cancel-suite` answers the same way, for the same reason.

**The suite stream runs beside the per-flow one rather than instead of it.** Every flow of a suite
goes through the same `runFlow` call a single run makes and emits `main:flow-run-event` unchanged, so
the flow tabs fold it without ever learning that a suite is running them — which is the whole of why
a rerun needs no second viewer (§10). `main:flow-suite-event` carries only what the per-flow stream
cannot: the roster, which of it is in front, and that the invocation is over.

**A suite spans scopes, so each entry carries its own.** §4.1b's selection is whatever the search
matched, and that routinely crosses a workspace and one of its collections; the channel took a single
`scope` for the whole invocation and validated every entry against it, which would have refused the
selection outright. An entry's `scope` defaults to the suite's, so §10's rerun — one suite's roster,
therefore one scope — sends none and is unchanged.

Each entry is **validated, run and named** against its own scope rather than merely checked against
it. §7.2 layers a scope's `.env` files over `process.env` and resolves a script's `require` against
its collection root, and 001 §5.2's `id` — what the roster names the flow by — is relative to it. A
collection flow run under the workspace's scope would therefore read the wrong `.env` and be recorded
under a path it does not sit at, neither of which says anything about itself in the report.

What stays the suite's is the invocation: its directory, the `suite.json` written into it, and the
environment tiers the run panel chose, which belong to the run configuration rather than to a scope.
001 §14.1 gives an invocation one directory, owned by the first selected flow's scope.

That check remains **containment, not membership**. It guarantees an entry resolves inside the root
sent *with* it, and cannot say the root is one the app has open — no check on this side could. A
per-flow scope therefore widens an invocation to several roots rather than to none: every entry is
still refused unless it sits inside the one it was checked against.

**Every run of a suite is given the suite's directory as `overrides.capture.dir`.** Without it the
engine mints a suite of one per flow (001 §14.5), and a rerun of five flows would leave five suite
directories behind — five things to collect, and nothing on disk naming the invocation that produced
them.

**A flow that fails does not stop the suite.** The point of re-running what did not pass is learning
which of those flows are still broken, and a suite that halted on the first would answer that
question one flow per invocation.

**A flow refused before `run:start` gets a `suite:flow-end` with `outcome: 'invalid'` and no start.**
`suite:flow-start` carries the `runId` a reader would open, so it is sent once the run has an
identity rather than before — and a flow that never got one never ran, which 001 §14.6 calls
`invalid`. The flows a cancel never reached emit nothing at all; they exist only in the roster, and
there they are `cancelled` rather than absent (§10).

**The roster is written when the suite finishes, a cancelled one included**, which is the second
thing quitting has to wait for. §4.2 already aborts an in-flight run through 001 §11.3's path and
waits under `SHUTDOWN_CAP_MS`; a suite's own work outlives the run it is executing by exactly one
file, and that file is the record of which flows the quit never reached.

### 11.4 What 002 changed in 001

Writing this spec found four things in 001 that had to change. **All are applied**; they are
recorded here because the reasoning belongs with the spec that produced it, and because a reviewer
comparing the two documents should know which parts of 001 moved and why.

Two are changes to a *contract* — and both are additive, so 001 §15's compatibility rules are not
engaged.

- **§14.5 — `run.json`, written at run start** (`runId`, flow path, `startedAt`), beside the
  `summary.json` written at the end. This is a contract change. A run's identity was recoverable
  only from a file that does not exist until the run finishes, so neither an in-progress run nor an
  interrupted one could be attributed to its flow at all — and listing the run currently being
  watched is §10's ordinary case, not an edge. 001-C's R4g2 covers the writer; 002-C's U4.8 and U4.9
  cover the reader.
- **§13.2 — `FlowContext.redactHeaders`**, the run's `config.redactHeaders` from the root flow, the
  same value and the same scope the capture is given. The other contract change. §14.4's policy
  governs a *host* surface too once a host has one (§8.5), and a host applying the built-in denylist
  alone would silently unmask exactly the headers an author added to the list. 001-C's R4n covers it
  alongside the capture assertions it belongs with.
- **§5.1 — one environment tier, not two.** It described workspace-scoped flows resolving "against
  workspace and global environments (both of which Bruno already has)". Those are one mechanism
  (§7.2). Left alone, a reader looks for a workspace environment scope that does not exist and an
  implementer builds a second selector for it.
- **§13.2 — `ListDirectory`, and a pointer to the read-only entry points** in §11.1 and §11.2 here,
  so the boundary's readers learn the package's surface is five functions rather than two.

Three consequential edits followed from those: 001 §3's UI non-goal now scopes itself to the builder
and points here; 001 §19 loses its two UI rows, per its own rule that a specified item leaves the
table rather than being duplicated, with the still-deferred remainder tracked in §15 here; and
001-C §8 hands the UI to 002-C instead of recording an absence.

## 12. Fork isolation

All renderer code lives under `packages/bruno-app/src/fork/`, the directory 001 §13.3 establishes:

```
packages/bruno-app/src/fork/
  registry.js                          # the delegation surface upstream calls into
  tabTypes.js                          # leaf: the fork's tab types, imported by upstream's strip
  tabGroup.js                          # leaf: §4.2's grouping rule
  snapshot.js                          # §7.2's persisted run configuration and §4.2's workspace tabs
  jest.setup.js                        # the fork's own test environment — see §12.1
  hooks/
    useTrailingSplit/index.js          # §9's draggable graph/detail split, on either axis
    useAutoSave/index.js               # §4.3's interval save, on the app's own preference
  flows/
    slice.js                           # flows, describe results, run state keyed by flow path
    actions.js                         # the invokes of §11.3, as thunks
    restoreSession.js                  # what `snapshot.js` wrote, read back on the first scope watch
    ipcEvents.js                       # registers the listeners in the table above
    collectionScope.js                 # which collection a flow's tab and rows belong to
    networkRequests.js                 # §8.5's merged devtools list
    flowTree.js                        # §4.1a's folder derivation, shared by every bucket
    flowFileName.js                    # what a flow file may be called — §4.1c and §4.4, one rule
    retargetTabs.js                    # §4.4's rename, followed to every tab keyed on the old path
    FlowSidebarSection/index.js
    CreateFlow/
      index.js                         # §4.1c's form, and §4.7's duplicate over a source
      flowDocument.js                  # the text a created flow starts as
    FlowProperties/index.js            # §4.4's dialog
    RenameScript/index.js              # §4.5's rename, the one thing a script's row menu offers
    ForkSpecialTab/
      index.js                         # the strip's fork tabs, and their unsaved marker
      ConfirmFlowYamlClose/index.js    # §4.4's close guard
    FlowTabLabel/index.js              # one label per tab type — flow, YAML, script, fixture —
    FlowYamlTabLabel/index.js          # each reached through the tab-label registry
    FlowScriptTabLabel/index.js
    FlowFixtureTabLabel/index.js
    FlowTabHeader/
      index.js                         # §4.2's "API Flows" header, replacing CollectionHeader
      EnvironmentPicker/index.js       # §7.2's selector, the one workspace control it keeps
    FlowTabPane/
      index.js
      FlowGraph/
        index.js
        layout.js                      # ranks -> coordinates
        follow.js                      # §8.2's view, following the step in flight
        zoom.js                        # §5.2's scale: the stops, fit, and what a zoom holds still
        pan.js                         # §5.2's drag of the canvas, and what tells it from a click
        ViewControls/index.js          # §5.2's zoom controls and the map of the flow
        navigate.js                    # §5.2's find and arrow keys: which steps match, which is next
        StepSearch/index.js            # §5.2's find box
        EmptyFlow/index.js             # 005 §5.1's card on a flow with no steps
        apiColors.js                   # §5.1's colour per `apis:` binding
        subflowColors.js               # §5.4's colour per expanded sub-flow
      Inspector/index.js               # §9's pane beside the graph: its width, header, tabs
      StepDetail/
        index.js
        BodyView/index.js              # §9's wide view of both bodies
        BodyView/compare.js            # §9's JSONPath filter and body comparison
        BodyView/BodyDiff/index.js     # §9's Compare view
      RunControls/index.js
      RunConfiguration/index.js        # §7.2's panel, opened from the run control
      IterationStrip/index.js          # §8.3's per-iteration status chips
      RunSelector/index.js
    FlowDialogScope/index.js           # the flows look, for a dialog upstream's Modal draws
    tokens/index.js                    # the flows colours, one set per theme mode
    FlowYamlTabPane/index.js           # §4.3's raw editor
    FlowSourceTabPane/index.js         # §4.5's script and §4.6's fixture, one editing pane
    FlowSuiteTabPane/index.js          # §10's suite tab: the roster, whole
    FlowRunTabPane/index.js            # §10's run tab: a run read from its own directory
    FlowRecordTabLabel/index.js        # the strip label of those two
    records.js                         # §10: opening a record tab, and a run from a folder
    runLocation.js                     # §10: the root a capture directory is contained in
```

**`useTrailingSplit` is a deliberate near-duplicate of upstream's `hooks/useDragResize`**, which does
the same job on the horizontal axis only. Widening that hook to take an axis is the better call in a
repository that owns its code, and the wrong one here: it is an upstream edit re-merged at every
pull, against a few dozen fork-owned lines that never conflict. The two keep the same controlled
shape — caller owns the persisted value, hook owns the drag state — so reading one teaches the other.

Electron-side code is a new directory and a new file upstream does not have:

```
packages/bruno-electron/src/
  ipc/flow/
    index.js                           # registerFlowIpc — the channels in §11.3
    ports.js                           # the seven ports of 001 §13.2
    variables.js                       # §7.2's tiers, flattened
    collectionConfig.js                # §7.2b's auth profile and §7.3's proxy/certificate config,
                                       # read off the collection root the flow's scope names
    runLocation.js                     # §10: what a picked directory is, and its root
  app/flowsWatcher.js
```

`ipc/flow/` is a directory rather than the single `ipc/flow.js` this spec first named, following
`ipc/mock-server/`: the ports are the largest part and are the part worth unit-testing on their own,
and `.claude/rules/electron-ipc.md` asks for handler files that stay small. `require('./ipc/flow')`
resolves either way, so 001 §13.4's manifest row is unaffected.

The watcher starts from inside `registerFlowIpc`, so it rides 001's existing entry and adds nothing.

### 12.1 The manifest delta

001 §13.4's table is the contract for the whole feature. Run & observe adds **eleven files** to it,
and grows one row that was already there:

| Upstream file | Edit | Lines |
|---|---|---|
| `packages/bruno-app/src/providers/App/useIpcEvents.js` | import, register fork IPC listeners, and call the returned disposer in the teardown | 3 |
| `packages/bruno-app/src/components/Devtools/Console/index.js` | import, select the flow requests through the registry, and merge them into the panel's list under its own workspace and clear scoping (§8.5) | 4 |
| `packages/bruno-app/src/components/RequestTabs/index.js` | imports, the strip's grouping rule, and the header a fork tab gets instead (§4.2) | 5 |
| `packages/bruno-app/…/RequestTabs/RequestTab/index.js` | §4.4's close guard: one import, and a branch handing a fork tab to the registry | +3 |
| `packages/bruno-app/src/components/CodeEditor/index.js` | a `knownGlobals` prop, into the linter's `globals` and re-linted when it changes — 005 §9.2 | 5 |
| `packages/bruno-app/package.json` | the `@dagrejs/dagre` dependency the graph's layout needs (§5.2) | 1 |
| `packages/bruno-app/jest.config.js` | a second `setupFiles` entry, pointing at the fork's own test setup | 1 |
| `packages/bruno-app/src/providers/ReduxStore/middlewares/snapshot/serializeSnapshot.js` | import, and write the fork's own section into the snapshot's `extras` (§7.2) | 2 |
| `packages/bruno-app/src/providers/ReduxStore/slices/workspaces/actions.js` | import, and the restore of workspace-scoped flow tabs after the scratch collection mounts | 2 |
| `packages/bruno-tests/src/index.js` | require and mount the `/api/settle` router — the stateful endpoint [002-C](./002-api-flows-ui-conformance.md) §2 needs for a polling scenario | 2 |
| `e2e/pages/index.ts` | re-export the flows page module | 1 |
| `e2e/pages/locators.ts` | import, and add `flows` to the common locator tree | 2 |

**The `CodeEditor` row buys a linter that stops calling correct code broken.** A flow's script is
evaluated with 001 §8.6's library composed into its prelude, so a helper is in scope by its name —
and the linter, which knows the sandbox globals and nothing else, reports every one as *is not
defined*. There is no seam: the lint options are built inside the component from constants, and
nothing a caller passes reaches them. The edit is a prop of the editor rather than anything about
flows — *names the caller knows are in scope* — so it is the shape upstream would have written, and
the flow-specific half (which names, and where they come from) stays in fork-owned code.

**The two new rows are the cost of §5.2's layout engine, and the second one is a registry again.**
A dependency has to be declared by the package that imports it (`.claude/rules/architecture.md`), so
the `package.json` line has no fork-owned home; it is one line at the least churn-prone point of a
file whose conflicts are already routine. The `jest.config.js` line buys the same saving the IPC
registry does: jsdom ships no `structuredClone`, which dagre calls, and the shim lives in
`src/fork/jest.setup.js` rather than in upstream's `jest.setup.js` — so the fork's *next* test-environment
gap costs no upstream edit at all.

**The last three rows are the e2e harness, and they are counted for the reason 001 §13.4 counts its
two readme rows** — the manifest is a merge checklist, not a code inventory. Upstream owns
`e2e/pages/`'s barrel and its locator tree, and a merge that dropped either line takes
[002-C](./002-api-flows-ui-conformance.md)'s whole suite with it: every scenario reaches the UI
through `common.flows`. Each is one line at the end of a list, and the flows page module they point
at is a new file upstream does not have. `bruno-tests` is the same trade one layer down — a router
file of its own, mounted by two lines beside the routers already there, rather than a stateful branch
added to an existing one.

**The snapshot row is a registry again, and it is the reason §7.2's "existing snapshot middleware" is
one line rather than a fork of it.** Upstream's `serializeSnapshot` builds the whole persisted shape,
and there is no seam in it: a fork that wanted its own state remembered across restarts either edits
that function or writes a second middleware over the same store. The edit is an import and one
assignment handing a whole section to `serializeForkSnapshot`, which decides what goes in it —
so the *next* thing the fork persists costs no upstream edit, exactly as the reducer map and the IPC
disposer do. It writes under `extras.flows` rather than adding a top-level key, which is the one
place upstream's shape already tolerates a stranger.

**The `workspaces/actions.js` row is one line at a known point, and that is the whole of why it
exists.** §4.2's workspace-scoped flow tab is the one tab upstream's snapshot cannot restore: it
belongs to the workspace's *scratch* collection, which the serializer skips and the workspace's own
hydration excludes by uid. Restoring one needs that collection's uid, and the fork learns of a
workspace by watching its flow scope — which runs *alongside* the workspace switch rather than after
it. So the restore used to fire whenever a scope was watched, skip every workspace whose scratch
collection had not mounted yet, and rely on a later scope being watched to try again: a tab that came
back or did not according to which of two unordered paths finished first. `switchWorkspace` mounts
the scratch collection and then hydrates its tabs, and this is one line in that sequence, handed the
snapshot the caller has already read. It needs no new fork file — `restoreForkWorkspaceTabs` is a
function on the registry, beside the reducers and the IPC disposer, and it defers to
`flows/restoreSession.js` through a dynamic import so the registry's eager graph stays clear of
upstream modules.

**Re-running failed flows adds nothing to this table either**, and it is the widest feature yet to
manage it: §11.3's three invoke channels and its suite stream ride `preload.js`'s pass-through and
the one fork disposer already counted above, the runner is a new module in the fork's own
`ipc/flow/`, §4.1's menu entry and progress count are markup inside a fork-owned section header, and
the rest is 001 §14.5's roster format in `@bruno-max/flow`. 001 §13.4 records the CLI half of the
same nil return. A feature this shape landing with an upstream footprint of zero is the amortization
below, observed rather than predicted.

**§4.1b adds nothing either**, and its one temptation was `components/SearchInput`. Reuse would have
been the rule (`.claude/rules/conventions.md`) and is wrong here on the component's own terms: it
autofocuses, and carries a fixed DOM `id` any second instance on the page would share. This row is
rendered for as long as the section is open rather than toggled on by a gesture, so it would take the
caret from whatever the reader was typing every time the section came back. Upstream's own
`Sidebar/Collections/CollectionSearch` is bespoke for that reason too, so the fork's row is a sibling
of that rather than a divergence — and is styled to read as one. The play button rides §11.3's
existing suite channel, and the section header is fork-owned markup.

The app also does **not** import `@bruno-max/flow` for the matching. The engine's entry reaches
`runFlow` and `@usebruno/js`'s Node sandbox, which has no business in a browser bundle, and
`bruno-app` declares no dependency on it. Only the predicate — two lines over an array of strings — is
spelled in the fork directory; the extraction the two hosts must agree on stays in the engine and
arrives on the tree entry (§11.3), which is the half that would actually drift.

**§4.5 adds nothing at all**, and it is the clearest case the registry has made yet: a third tab
type, its own pane, its own label, its own editing session and a new sidebar section, reaching the
app entirely through delegation points that already exist. `FORK_TAB_TYPES` is fork-owned, so adding
`flow-script` wires the type into `specialTabs`, the pane registry, the strip's grouping, the header
and §4.4's close guard in one line of fork code. The watcher needed no new scope either — chokidar
already watches `flows/` recursively, and `.js` files were being watched and filtered out.

**§4.4 adds no row, and grows one.** `RequestTab/index.js` is already in 001 §13.4's table at three
lines, and the close guard takes it to six: `isForkTab` joins the `fork/tabTypes` import that was
already there, the registry supplies the tab, and the branch is two lines. Everything the guard
actually does — the dirty test, the prompt, the save — is fork-owned, because the line is a
delegation and not the feature. The rest of §4.4 costs nothing at all: the dialog is a sidebar-row
menu item, its IPC rides `preload.js`'s pass-through, and the rename retargets tabs through
`closeTabs` and `addTab` rather than through a reducer of its own. That last one is a deliberate
trade — a retargeted tab moves to the end of the strip — and it is the shape of trade this section
keeps making, because the alternative is a conflict re-paid at every merge.

**§4.3 adds nothing to this table, and that is the registry earning its keep.** A whole second tab
type — its own pane, its own label, its own IPC channels, a menu on the sidebar row — reaches the app
through delegation points that already exist and dispatch on nothing: `SpecialTab`'s `default:` case
hands any unrecognized type to `ForkTabLabel`, `RequestTabPanel` asks `isForkTab`, `preload.js`
forwards any channel. The indirection was paid for once by the first flow tab; the second cost zero
upstream edits, which is exactly the saving §12 predicted and the reason to keep paying it that way.

**Two of those lines are inseparable, and the reason is structural.** Every listener in that file is registered as
`const removeXListener = ipcRenderer.on(...)` and then called in the `useEffect`'s returned cleanup
function. A single registration line without the matching teardown line would leak a listener across
hot reloads and re-mounts. The fork registers all of its listeners in one call returning one
disposer, so the count stays flat however many channels §11.3 grows — the third line is the `import`,
which 001 §13.4's table now counts for every delegation.

**A third upstream file was avoided, and the avoidance is the design.** Every response the app had
ever rendered belonged to a collection, so `ResponsePane/QueryResult/QueryResultPreview` dereferences
`collection.uid` freely; §8.5's rows were the first that could arrive without one, and guarding that
component was the first fix reached for. It was withdrawn: the guard is a third upstream edit
re-merged forever, and §8.5's scratch-collection rule makes the state it guards against unreachable
instead. The rule of thumb it came from — when the choice is between changing an upstream file and
making the state that needs the change impossible, the second is cheaper at every future merge —
holds beyond this instance. (The guard is still a real upstream defect: the timeline's own body block
passes a possibly-undefined `item` into the same component. It belongs in a PR to `usebruno/bruno`,
not in the fork.)

**The `RequestTabs` edit is the second half of §4.2's borrowed collection.** Borrowing one is what
lets a flow be a tab at all; it is also an implementation detail the user should never see, and
unmodified it leaks twice. The strip groups by `collectionUid`, so a workspace-scoped flow opens
beside the workspace's permanent **Overview** and **Environments** tabs; and `CollectionHeader`
renders the collection it is handed, so the same flow gets the *workspace's* header, complete with a
workspace switcher. Neither has anything to do with the flow. The grouping rule becomes collection
**and** side-of-the-fork — symmetric, so the workspace's strip gains no flows either — and a fork tab
brings its own header. Both go through leaf modules (`fork/tabTypes`, `fork/tabGroup`) rather than
the registry, so upstream's tab strip does not pull the fork's component tree in.

**The DevTools lines add to a block rather than replace it.** `Console/index.js` builds the panel's
list once and hands it to `NetworkTab`; the fork selects its flow requests through the registry and
spreads them into that list through `flowRequestsWithin`, which filters by the collections and clear
time the panel already computed. Upstream keeps owning which requests the panel shows, and the fork's
rows follow any change to that rule without a fork edit. A merge that drops the spread shows up as
flow requests vanishing from the panel, which 002-C U2.12 catches.

**Which scopes to watch costs no upstream line at all.** §11.3 has the renderer name them, and the
fork learns what is open by subscribing to `main:workspace-opened` and `main:collection-opened` —
the channels upstream already broadcasts. `ipcRenderer.on` is additive, so the fork's listeners sit
beside upstream's own handlers rather than replacing or editing them.

Two alternatives were considered:

- **Mount the listener from a fork component instead**, which needs no upstream edit at all. Rejected
  because run events must be folded into the slice whether or not any flow UI is mounted — 001 §11.3
  keeps cleanup steps running after cancel, and §4.2 keeps a run alive across a closed tab. A
  listener whose lifetime is a component's would drop events exactly when a run is still going and
  nothing is watching it.
- **Gate the feature behind upstream's `BETA_FEATURES` map** (`bruno-app/src/utils/beta-features.js`),
  as Mock Server does. Rejected: it is a third upstream line for something the fork registry can
  decide by itself, and a fork-owned flag does not collide when upstream adds a beta key.

Everything else lands on hooks 001 §13.4 already claims: the pane registry, the tab-label registry,
the reducer map, the sidebar-section list, and the two tab-type constants. `Sidebar/index.js` builds
its sections in a `useMemo` array, so the spread there is genuinely one line at a stable point.

**One new dependency, and it is a considered reversal.** The graph's *rendering* is still hand-rolled
SVG; its layout is `@dagrejs/dagre` (§5.2), which is a line in `bruno-app/package.json` and a row in
the manifest below. §13 records why the original rejection was revisited and what the reversal is
worth.

## 13. Rejected alternatives

**A graph library — React Flow, or dagre for layout alone.** ~~Rejected for v1~~ — **reversed for
layout, on evidence.** The original argument was that a library's value is concentrated in
interactive editing and this graph is a *view* of a document, so a dependency on an upstream
`package.json` bought pan, zoom and a minimap nobody had asked for — true when written. §5.2 has
since gained a scale and a map, which is a change in the *demand* rather than a fault in the
reasoning: both are the drawn size of the one SVG and a second, smaller copy of it, and needed no
library. What that argument missed is that
**edge routing is not an interaction feature**: it is what makes a static drawing legible, and the
hand-rolled layout had none. The first real flow to arrive — `seed-verified-company`, 18 steps, 63
edges — put 40 of those edges through boxes they did not connect, because an edge spanning six ranks
was drawn as one curve from the producer's right edge to the consumer's left. Waypoint routing,
crossing-minimised ordering within a rank and per-edge ports are each a hard algorithm and together
they are a layout engine; writing one to avoid a dependency is the worse trade.

`@dagrejs/dagre` rather than React Flow: layout only, no React, no viewport, no interaction model.
The drawing stays this fork's own SVG, so §5.1's `foreignObject` text, §8.2's halo and §5.3's edge
treatments are unaffected, and **the engine keeps deciding ranks** (§5.2, §11.1) — dagre is
constrained to reproduce 001's ranking rather than to invent one. That containment is what makes the
reversal cheap to undo: the seam is one module, `layout.js`.

React Flow remains rejected. This section once added that it remained the right base for the visual
builder; [005](./005-api-flow-builder.md) §11 reverses that on the same evidence — positions are the
engine's ranks and exist nowhere in the file, so the builder edits structure and the drawing follows.

**Flows nested inside the collection tree.** Better adjacency, rejected on fork cost — §4.1.

**A separate tab type per run.** Comparing a red run to a green one by putting each in its own tab is
tempting, but it multiplies tab types for what is a selector, and 001 gives runs no identity outside
the flow that produced them. Diffing two runs is a real want and is recorded in §15.

**A renderer-side parser, for either the flow or the capture.** It would remove two IPC round-trips
and cost a second implementation of a 001 contract — §11.1 and §11.2.

**Live-run-only, with captures left to the CLI.** The smallest possible spec, and it fails goal 4: a
step that goes red in the app would send you to a terminal to find out why, which is the problem §1
describes.

**A `request` event on `FlowEvent`, feeding §8.5's panel from the event stream.** It needs no new
channel and no new port argument. Rejected because it puts bodies back on the event stream that 001
§13.2 deliberately keeps them off — every host would serialize them, `bru` included, for a panel only
one host has. The dispatch port already holds the request and the response, so reporting from there
costs the engine nothing.

**Pushing flow requests into the collection's `timeline` instead.** The panel would need no change at
all. Rejected because a workspace-scoped flow has no collection (§7.2), so it would either drop those
requests or invent an attribution for them — and it would make a flow's requests indistinguishable
from a request tab's inside a collection's own state, which the autosave and snapshot paths also read.

**An editable document view.** Making the YAML pane editable is a small change to the component and a
large change to the spec — it needs the lossless round-trip rules of 001 §15 and
`.claude/rules/dsl-changes.md` to hold against a UI that writes, plus a decision about what happens
while text is mid-edit and unparseable. That is the builder's problem, and taking it on here would
mean shipping half of it.

## 14. Open questions

The three raised in review are resolved into the body: the workspace-scoped environment tier
(§7.2), run lifetime across quit and restart (§4.2, §10), and how a run is surfaced without its tab
(§4.1). Two of them changed 001 rather than only 002 — workspace and global environments are one
mechanism where §5.1 described two, and §14.5 needed a `run.json` at run start or a run has no
identity until it finishes. Both are applied; §11.4 records what moved.

A later audit raised four more. **Three were 001's to answer and are now answered**, all three the
way this spec needed:

- **`StepResult` carries schema-validation outcomes** — 001 §13.2 gains a `validation` field
  separate from `assertions[]`, so §9's **Validation** tab reads the result and 002-C U4.10 holds as
  written, with the outcomes surviving capture being disabled.
- **`step:start` / `step:end` fire for sub-flow internals**, which appear as ordinary members of a
  flat `steps[]` with namespaced ids (001 §13.2). §5.4's inline expansion populates live rather than
  from a capture after the run, and 002-C U1.8 stands.
- **`describeFlow` resolves remote `apis:`** through the `ReadSpec` port added in 001 §13.2, now in
  §11.1's signature. A flow binding an `https://` document returns a graph, not diagnostics.

One was this spec's own and is now settled: **`readRun` and `readCapture` enforce containment**
because their options grew a required `scopeRoot` (§11.2). The alternative — trusting a `dir` from
the renderer — was the state of the code for as long as the question stood, which is the reason the
question was worth writing down.

Details left to implementation, as they do not change a contract:

- The exact indicator treatment on a sidebar row and tab label (§4.1), which is styling.
- Whether the graph's data-edge toggle (§5.3) remembers its state per flow or per app.

## 15. Future work

Deferred deliberately. As in 001 §19, this is distinct from §3 (outside the feature's purpose) and
§13 (considered and decided against): these are wanted, but not now.

**The same split 001 §19 draws applies here**, and for the same reason: *v1* is what this fork ships
and what the upstream pull request carries, *v2* is what begins once that merge lands, and §15.2 is
everything wanted with no release attached. 001 §19 defines the line; this section applies it to the
app so that a UI deferral is recorded once rather than in two tables that would drift.

### 15.1 v2 — after the upstream merge

| Item | Why not v1 | What it needs |
|---|---|---|
| **`--dry-run` in the app** | It arrives with the engine mode it displays: 001 §19.1 has the CLI half in v2 for the same reason, and an app dry-run pane with nothing behind it would show a request the engine never materialized. The premise this row used to carry — that the engine already supports it — was never true, which 001 §18 flags | The engine's dry-run mode first (001 §19.1), then a run mode in the app that materializes without dispatching and a pane showing §9's request tab with no response |

### 15.2 Wanted, with no release attached

| Item | Why not now | What it needs |
|---|---|---|
| **Running one step or a subgraph** | 001 defines execution for a whole flow; a subset needs semantics for what its dependencies resolve to | A definition of partial-run state — probably seeding `steps.*` from a previous run's capture, which is a format question, not a UI one |
| **Diffing two runs** | §10 makes both runs readable, which is the prerequisite, and §9's wide view compares the two bodies of one step. What to diff across runs (bodies? outputs? timings? which steps changed status?) is unclear without watching people use it | A diff model over `StepCapture`, and evidence about which comparison people reach for first |
| **OS-level run notifications** | §4.1 covers the ambient case; an OS notification is a third surface needing a preference, and no Electron `Notification` usage exists in the app to build on | Evidence that flows run long enough for people to leave the app during one |
| **Opening a `connectors.yml` from its diagnostic** | §6 lists a connector-file diagnostic with its file and line named and no control, because the app has no tab that can open a file that is not a `.flow.yml` | Three things, not one: an electron read guard for a `connectors.yml` under the scope root, a watcher on it so a fix re-validates the flows it serves, and a tab type for a file that is not a `.flow.yml` |
| **Cross-run trends** | §3 excludes analytics, and `.bruno-runs/` is a directory the user prunes by hand (001 §3) rather than a store with a queryable history | A durable run store, which is a different feature from reading artifacts |
