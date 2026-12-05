# Launch surfaces and modules

Hadamard's GUI is not one monolith: the same local runtime can be composed into different **launch surfaces**, and optional **modules** decide which capabilities exist at all.

## Launch options

| Command | Surface | What you get |
|---|---|---|
| `npx hadamard-gui [work-dir]` | **full** | The main Hadamard app: project overview, conversations, project workbench, plus every enabled module. |
| `npx hadamard-gui --surface harness [work-dir]` | **harness** | Full-suite agent-only window: conversation, transcript, composer, model/permission controls. No project overview, no workbench, no canvas. |
| `npx hadamard-harness [work-dir]` | **standalone** | The independent minimal Harness product: its own kernel and UI, six tools, AGENTS-only context, durable task recovery. It is not the full-suite module window. |
| `npx hadamard-gui --surface canvas [work-dir]` | **canvas** | Canvas-only window: the Excalidraw workspace, canvas list, agent review and validation panels. No app sidebar, no chat. |
| `npx hadamard-canvas [work-dir]` | **standalone canvas** | The separately packaged Hadamard Canvas product with its own backend and package. |

The full GUI and its `--surface` variants share the same localhost backend, projects, sessions, settings and canvas documents; only the app shell changes. The standalone Harness and standalone Canvas products have their own composition roots and storage. See [Hadamard Harness](./hadamard-harness.md) and [Hadamard Canvas](./hadamard-canvas.md).

Equivalent flag/env forms for the full app:

```bash
npx hadamard-gui --surface harness [work-dir]
npx hadamard-gui --surface canvas [work-dir]
HADAMARD_GUI_SURFACE=canvas npx hadamard-gui [work-dir]
```

## Modules

Modules are the composable capabilities behind the surfaces.

| Module | Default | Owns |
|---|---|---|
| `harness` | **on** | The agent chat surface: conversation, composer, model configuration, agent monitor. |
| `canvas` | **off** | The Excalidraw design canvas, `/api/canvas/*`, canvas agent tools and canvas session context. |

### Personalize the full app

Open **Settings → Personalization → Modules** and toggle **Harness** / **Canvas**. The choice is persisted in `~/.hadamard/settings.json` (`modules.<id>.enabled`) and the runtime reloads immediately:

- module off → its UI, tools, context part and HTTP routes are not registered;
- module on → it appears in the full app (e.g. the **Canvas** project tab);
- the full app composes **whatever is enabled**.

### Standalone surfaces force their module set

Standalone modes ignore the persisted toggles for that process so the window is deterministic:

- `--surface harness` → `harness` on, `canvas` off (even if canvas is enabled in settings);
- `--surface canvas` → `canvas` on, `harness` off (even if canvas is disabled in settings).

Nothing is persisted by a standalone launch; switching back to `hadamard-gui` uses your saved module preferences.

## Examples

```bash
# Full-suite agent-only window (shares the full app's backend)
hadamard-gui --surface harness ~/work/my-project

# Standalone minimal Harness product (separate kernel and UI)
hadamard-harness ~/work/my-project

# Design-only, full-screen Excalidraw with the agent review panel
hadamard-canvas ~/work/my-project

# Main app: chat + canvas tab because both modules are enabled
hadamard-gui ~/work/my-project
```

## Same data, different shells

- Sessions, projects, memory, issues and canvases of the full app live in the shared Hadamard data root / project `.hadamard` directory.
- A canvas created in the full-suite canvas-only surface is immediately visible in the full app (and vice versa).
- Agent tools are only registered where the owning module is active: the full-suite canvas-only window has no chat loop, and the full-suite harness-only window has no canvas tools.
- The standalone Harness stores its own tasks, runs and checkpoints under `~/.hadamard/harness/workspaces/<workspace-hash>/`; it does not share the full app's session list. The standalone Canvas package manages its own workspace data.
