<div align="center">

# JIRA Desktop

**A high-speed, keyboard-first desktop workstation for Jira Software, Jira Service Management, and JSM Assets CMDB.**

![Electron](https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?style=flat-square&logo=react&logoColor=111827)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-5-6E9F18?style=flat-square&logo=vitest&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-0078D6?style=flat-square&logo=apple&logoColor=white)

[Overview](#overview) ·
[Capabilities](#core-capabilities) ·
[Live Watch](#live-watch--desktop-notifications) ·
[Architecture](#architecture--security) ·
[Quick Start](#quick-start) ·
[Jira Cloud Setup](#connecting-to-live-jira-cloud) ·
[Shortcuts](#keyboard-shortcuts) ·
[Development](#development--testing)

</div>

---

## Overview

**JIRA Desktop** eliminates browser tab sprawl by bringing **Jira Cloud**, **Jira Software**, **Jira Service Management (JSM)**, and **JSM Assets / CMDB** into a single frameless Electron desktop workspace. Designed for SREs, platform engineers, IT operations leads, and engineering managers, it pairs multi-tab issue inspection and keyboard-driven navigation with direct Atlassian Cloud API integration.

Switch between two workspace modes directly from the title bar:

| Mode | Purpose | Persistence & Data |
| :--- | :--- | :--- |
| **NovaCorp Enterprise (Demo)** | Explore every feature immediately with zero Atlassian setup — Software boards, active sprints, JSM SLA queues, pending CAB approvals, and a 24-node CMDB topology graph. | Persisted locally in `localStorage` and resettable anytime from **Appearance**. |
| **Live Jira Cloud** | Work directly against your `*.atlassian.net` tenant across REST v3, Agile 1.0, JSM Service Desk, and JSM Assets Cloud APIs. | API token encrypted at rest via **Windows DPAPI / macOS Keychain** (`Electron safeStorage`); sync metadata stored locally. |

---

## Core Capabilities

### Tabbed Multitasking, Title Bar & Command Palette
- **Multi-Tab Workspace (`WorkspaceTabBar`)**: Keep a pinned primary workspace view alongside dynamic open tabs for individual tickets, CMDB asset records, and side-by-side views (including a one-click **`+ Assets`** tab launcher). Supports middle-click to close, right-click to close other tabs, `Ctrl+Tab` / `Ctrl+Shift+Tab` (or `⌘⇧[` / `⌘⇧]` on macOS) cycling, and `Ctrl+W` / `⌘W`.
- **Global Command Palette (`Ctrl+K` / `⌘K`)**: Instant fuzzy search across issues, CMDB assets, saved JQL filters, views, workspace sync, issue creation, and theme toggles.
- **Native Desktop Window (`TitleBar`)**: Uses native macOS traffic lights (`titleBarStyle: 'hidden'`) and application menu bar on macOS, and a frameless custom window on Windows. Includes the Demo/Live workspace switcher, persistent live worklog stopwatch pill (pause, resume, stop & log directly from the header), quick-create button (`C`), manual sync trigger, and Live Watch status popover.

### Personal Command Center (`My Work`)
- Six focused triage tabs: **Assigned**, **Activity**, **Watching**, **Mentioned**, **Approvals**, and **Recent**.
- Urgency-ranked triage with SLA breach and `< 1h` risk indicators, **Needs Reply** detection, unread/read state tracking, inline status transitions, one-click worklog timer start, and an inline **Quick Reply** composer supporting **Internal agent note** vs. public replies.

### Executive Telemetry & Jira Dashboards (`Analytics`)
- **Executive Overview**: Active sprint burndown, issue lifecycle distribution, team workload charts (Recharts), SLA compliance percentage, and CMDB operational health pulse.
- **Jira Cloud Dashboard Importer**: Search, import, switch between, and refresh gadgets from your existing Jira Cloud dashboards directly inside the desktop client.

### Power JQL Explorer (`JQL Explorer`)
- Executes live JQL against Jira Cloud (`POST /rest/api/3/search/jql`) or evaluates queries locally in Demo mode via the built-in JQL query engine with syntax validation.
- One-click JQL snippets, a saved & favorite views sidebar, floating multi-select bulk action bar (**Set Status**, **Set Priority**, **Assign To**), and **CSV / JSON export**.

### Jira Software Delivery (`Boards`, `Backlog & Sprints`, `Roadmap Timeline`)
- **Boards**: Drag-and-drop Kanban & Scrum boards with quick filters (**My Issues**, **High Priority**, **Linked Assets**) and swimlanes grouped by **Assignee**, **Priority**, or **Epic**.
- **Backlog & Sprints**: Collapsible Epics filter panel, inline story-point editing, sprint start/complete controls, and sprint/backlog reassignment.
- **Roadmap Timeline**: Interactive Epics Gantt roadmap with expandable child milestones, **Months** / **Wide** zoom modes, and a `Today` indicator.

### Full Ticket Inspector (`Issue Detail`)
- Opens inside dedicated workspace tabs so multiple issues stay open side-by-side without losing your place.
- Renders rich **Atlassian Document Format (ADF)** descriptions and comments with inline embedded screenshots/media, copyable syntax-labeled code blocks, and `@mention` pills.
- **Attachments & Screenshots**: Attach files via file picker, drag-and-drop, or `Ctrl+V` / `⌘V` clipboard screenshot paste (on open tickets, in comments, and when creating new issues); preview authenticated Jira image thumbnails inline, open an in-app Lightbox viewer for images (with zoom), text/JSON/logs (with copy), and PDFs, download via native **Save As**, or remove attachments with confirmation.
- Live `editmeta`-driven system and custom field editing, workflow transitions, assignable user search, JSM Approvals banner, ticking SLA badges, Subtasks, Linked Issues, Linked CMDB Assets, **Internal Note** vs. **Reply to Customer** comments, Worklogs (manual duration input + live stopwatch), and full Changelog History.

### Jira Service Management (`Service Queues`)
- Multi-Service-Desk and queue navigation with authoritative live queue counts, live SLA countdown timers, breach detection, one-click **Approve / Decline** CAB decisions, and per-queue Live Watch bell toggles.

### Assets & CMDB Topology (`Assets CMDB`)
- **Dual Search Modes**: Quick **Serial / Asset Tag** lookup (across all schemas or scoped to one schema) and an **AQL Query Bar** with presets and saved/pinned searches.
- **Three Exploration Views**: Customizable **Table** (toggleable extra attribute columns + full CSV/JSON export), **Cards**, and an interactive pan-and-zoom SVG **Dependency & Blast-Radius Graph** with 1-hop cross-schema neighbor traversal.
- **Asset Detail Card**: View inline or in its own workspace tab, inspect object type attribute schemas, pick linked objects via searchable reference lookup, edit attributes inline, inspect connected Jira tickets, and create or update CMDB objects.

### Appearance & Personalization (`Appearance`)
- **Themes**: *Obsidian Dark* and *Porcelain Light*.
- **Accent Palettes**: *Cobalt Blue*, *Electric Indigo*, *Emerald Mint*, *Amber Gold*, and *Crimson Rose*.
- **UI Density**: *Compact*, *Comfortable*, and *Spacious*, plus a collapsible navigation sidebar and configurable background full sync (`Manual only`, `2m`, `5m`, `15m`).

---

## Live Watch & Desktop Notifications

Live Watch performs lightweight background delta polling using bounded `updated >= "-Xm"` JQL queries so you receive timely updates without triggering full workspace syncs.

| Setting | Options | Notes |
| :--- | :--- | :--- |
| **Polling Interval** | `15s`, `30s` (default), `1m`, `2m` | Configurable from **Appearance** or inspected from the Title Bar **Live** popover. |
| **Notification Scope** | `My Work Only` (default), `Selected Queues & Projects`, `All Projects & Queues` | Toggle individual JSM queues directly from **Service Queues** or pick projects in **Appearance**. |
| **Minimum Priority** | `Any`, `Medium & above`, `High & Highest`, `Highest only` | Filters out low-noise alerts while keeping high-severity incidents loud. |
| **Event Triggers** | New tickets in scope, Newly assigned to me, New comments & `@mentions` | Each trigger can be enabled or disabled independently. |
| **Alert Delivery** | In-app clickable toast cards, Native Windows notifications / macOS Notification Center, **Do Not Disturb** mute | Clicking a native desktop notification restores/focuses the window and opens the exact issue. |
| **Demo Testing** | **Send Test Alert**, **Simulate Incoming Ticket** | Test notification routing and UI cards directly in Demo mode. |

---

## Architecture & Security

```mermaid
flowchart LR
  subgraph Renderer["Renderer Process (Sandboxed UI)"]
    UI["React 18 + Tailwind CSS + Recharts"]
    Store["Zustand Store + Client Query Engine"]
  end

  Bridge["Preload contextBridge (contextIsolation: true)"]

  subgraph Main["Electron Main Process"]
    IPC["IPC Handlers + Native Notifications"]
    Vault["safeStorage (DPAPI / Keychain) + Atomic Config"]
    Client["JiraCloudClient (HTTPS)"]
  end

  subgraph Cloud["Atlassian Cloud APIs"]
    REST["Jira Platform REST API v3"]
    Agile["Jira Software Agile API 1.0"]
    JSM["JSM Service Desk API"]
    Assets["JSM Assets Cloud API v1"]
  end

  UI --> Store
  Store --> Bridge
  Bridge --> IPC
  IPC --> Vault
  IPC --> Client
  Client --> REST
  Client --> Agile
  Client --> JSM
  Client --> Assets
```

### Security & Local Persistence
- **Process Isolation**: BrowserWindow runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. Exposed capabilities flow strictly through `electron/preload.ts`.
- **Credential Encryption**: Jira Cloud API tokens never enter renderer memory and are encrypted at rest via Windows DPAPI or macOS Keychain (`safeStorage.encryptString`) in `%APPDATA%\jira-desktop\secrets.enc.json` (Windows) or `~/Library/Application Support/jira-desktop/secrets.enc.json` (macOS).
- **Atomic Configuration Storage**: Preferences, connection metadata, imported dashboards, and saved asset searches are written atomically to `%APPDATA%\jira-desktop\config.json` (Windows) or `~/Library/Application Support/jira-desktop/config.json` (macOS).
- **Runtime Guards**: Enforces a single application instance (`app.requestSingleInstanceLock()`) and validates `http://` / `https://` protocols before opening external URLs.

### Atlassian Cloud API Coverage

| Surface | Endpoints Used | Capabilities |
| :--- | :--- | :--- |
| **Jira Platform REST v3** | `/rest/api/3/myself`, `/search/jql`, `/issue` (`expand=names,editmeta,changelog`), `/transitions`, `/comment`, `/worklog`, `/issue/{key}/attachments`, `/attachment/{id}`, `/attachment/content/{id}`, `/dashboard`, `/filter`, `/user/assignable/search`, `/status`, `/project/search` | Workspace sync, live JQL search, dynamic field editing, transitions, comments, worklogs, authenticated attachment upload/preview/download, and dashboard import. |
| **Jira Software Agile 1.0** | `/rest/agile/1.0/board`, `/board/{id}/configuration`, `/board/{id}/sprint`, `/sprint/{id}/issue` | Scrum/Kanban board column discovery, active/future sprints, and sprint assignment. |
| **JSM Service Desk API** | `/rest/servicedeskapi/servicedesk`, `/queue`, `/queue/{id}/issue`, `/request/{key}/comment`, `/sla`, `/approval`, `/assets/workspace` | Service desks, live queue issue lists, internal vs. customer comments, SLAs, CAB approvals, and Assets workspace discovery. |
| **JSM Assets Cloud v1** | `https://api.atlassian.com/jsm/assets/workspace/{workspaceId}/v1/...` (with `ex/jira/{cloudId}` fallback) | AQL search, total counts, serial lookup, object type attribute schemas, linked object reference search, connected Jira tickets, and object CRUD. |

---

## Quick Start

### Prerequisites
- **Node.js 20+** and **npm**
- **Windows 10 / 11** or **macOS 12+** (Apple Silicon `arm64` & Intel `x64`)

### Install & Launch in Development Mode

```bash
git clone https://github.com/InvalidSatan/Jira_Desktop.git
cd Jira_Desktop
npm install
npm run dev
```

`npm run dev` builds the Electron main and preload bundles with `esbuild`, starts the Vite dev server on `http://127.0.0.1:5173`, and launches the Electron desktop window with Hot Module Replacement.

### Production Build & One-Click Launchers

```bash
# Build renderer (dist/) and Electron bundles (dist-electron/)
npm run build

# Launch production Electron app
npm run start
```

- **Windows**: Double-click **`Launch-Jira-Desktop.bat`** from Windows Explorer — it checks for `dist\index.html` and `dist-electron\main.cjs`, runs `npm run build` automatically if missing, and launches Electron directly.
- **macOS**: Make the launcher executable once (`chmod +x Launch-Jira-Desktop.command`) and double-click **`Launch-Jira-Desktop.command`** from Finder (or run `./Launch-Jira-Desktop.command`).

### Building Installers (`.dmg` / `.exe`) & Automated CI Builds

```bash
# On macOS: build separate Apple Silicon (arm64) & Intel (x64) .dmg and .zip artifacts
npm run dist:mac

# Or build a single macOS architecture:
npm run dist:mac:arm64
npm run dist:mac:x64

# On Windows: build NSIS installer and portable .exe
npm run dist:win
```

> [!TIP]
> **Automated GitHub Actions Builds**: `.github/workflows/build.yml` automatically typechecks, runs unit tests, and builds native **macOS (`arm64` + `x64` `.dmg`/`.zip`)** and **Windows (`.exe`)** artifacts on `macos-latest` and `windows-latest` runners for pushes to `main`, pull requests, and `v*` release tags.
> If installing an unsigned macOS `.dmg` (when Apple Developer signing/notarization secrets are not configured in GitHub Secrets), right-click **JIRA Desktop.app** → **Open** on first launch, or run `xattr -cr "/Applications/JIRA Desktop.app"`.

> [!NOTE]
> Running `npm run dev:vite` opens the UI in a standard browser using the built-in **NovaCorp Enterprise** Demo Workspace persisted to `localStorage`. Live Jira Cloud connectivity and OS-encrypted credential storage require the Electron desktop runtime (`npm run dev` or `npm run start`).

---

## Connecting to Live Jira Cloud

1. Open **Connections** in the left sidebar (or click the Workspace Switcher in the title bar).
2. Enter your **Jira Cloud Site URL** (e.g., `https://your-company.atlassian.net`), **Atlassian Account Email**, and an API token generated at [Atlassian API Tokens](https://id.atlassian.com/manage-profile/security/api-tokens).
3. Click **Test Connection** — JIRA Desktop verifies `/rest/api/3/myself` and automatically discovers Projects, Agile Boards, JSM Service Desks, and your JSM Assets `workspaceId`.
4. Click **Save & Sync Live**. Your API token is encrypted locally with Windows DPAPI or macOS Keychain and remains strictly inside the Electron main process.

<details>
<summary>Connection & Sync Tips</summary>

- **Partial Licensing**: If your Jira Cloud site does not include JSM or JSM Assets, **Test Connection** and **Save & Sync Live** still succeed for Jira Software and surface clear partial-sync notes rather than blocking access.
- **Manual Assets Workspace ID**: If automatic Assets workspace discovery is restricted by site permissions, you can paste your Assets `workspaceId` directly into the optional **JSM Assets Workspace ID** field before testing or saving.
- **Instant Workspace Switching**: Once configured, switch freely between **NovaCorp Enterprise (Demo)** and your **Live Jira Cloud** workspace from the top-left title bar menu without re-entering credentials.

</details>

---

## Keyboard Shortcuts

Press **`?`** anywhere outside an input field to open the in-app **Keyboard Shortcuts** modal.

| Shortcut (Windows / macOS) | Action |
| :--- | :--- |
| `Ctrl+K` / `⌘K` | Open Global Command Palette |
| `C` | Create New Issue |
| `⌘,` *(macOS)* | Open Appearance & Desktop Preferences |
| `G` then `M` | Go to **My Work** Inbox |
| `G` then `D` | Go to **Analytics** Dashboard |
| `G` then `E` | Go to **JQL Explorer** |
| `G` then `B` | Go to **Boards** (Kanban / Scrum) |
| `G` then `S` | Go to **Backlog & Sprints** |
| `G` then `T` | Go to **Roadmap Timeline** |
| `G` then `Q` | Go to **Service Queues** |
| `G` then `A` | Go to **Assets CMDB** |
| `Ctrl+Tab` / `⌘⇧]` | Switch to Next Open Tab |
| `Ctrl+Shift+Tab` / `⌘⇧[` | Switch to Previous Open Tab |
| `Ctrl+W` / `⌘W` | Close Active Ticket / Asset Tab |
| `Ctrl+Shift+T` / `⌘⇧T` | Reopen Last Closed Tab |
| `?` | Show Keyboard Shortcuts Reference |
| `Esc` | Close Topmost Modal or Return to Workspace Tab |

---

## Project Structure

```text
JIRA_DESKTOP/
├── .github/workflows/build.yml     # Automated macOS (arm64 + x64) & Windows CI builds
├── build/                          # App icons (.ico, .icns, .png, trayTemplate) & macOS entitlements
├── electron/
│   ├── main.ts                     # Native window/menu/tray, IPC handlers, safeStorage & notifications
│   ├── platformHelpers.ts          # Cross-platform window, menu, bounds & tray helpers
│   ├── preload.ts                  # Sandboxed contextBridge API exposed as window.jiraDesktop
│   └── jiraCloudClient.ts          # Atlassian Cloud & Data Center REST, Agile, JSM & Assets client
├── scripts/
│   ├── build-electron.mjs          # esbuild bundler for Electron main & preload (CJS)
│   ├── dev.mjs                     # Orchestrates Electron build, Vite HMR server & Electron launch
│   └── generate-icons.mjs          # Zero-dep generator for PNG, ICO, ICNS & macOS template tray icons
├── src/
│   ├── components/
│   │   ├── common/                 # AdfRenderer, AttachmentPreviewModal, Badges, CreateIssueModal
│   │   ├── drawers/                # IssueDetailDrawer (embedded tab ticket inspector)
│   │   ├── layout/                 # TitleBar, Sidebar, WorkspaceTabBar, CommandPalette, Modals, Toasts
│   │   └── views/                  # MyWork, Dashboard (+ gadgets), Explorer, Boards, Backlog, Timeline,
│   │                               # ServiceQueues, Assets (+ DependencyGraph, DetailCard, Modal),
│   │                               # Connections, Settings
│   ├── data/demoData.ts            # NovaCorp Enterprise demo dataset
│   ├── services/dataService.ts     # Electron IPC bridge & browser localStorage fallback adapter
│   ├── shared/                     # Shared TS types, ADF helpers, attachment utils, issue field utils, Live Watch config
│   ├── store/useAppStore.ts        # Central Zustand state & workspace/live action orchestration
│   ├── utils/                      # Query engine (JQL/AQL), Live Watch, platform helpers, Asset & attachment utils, Tests
│   ├── App.tsx                     # Root workspace shell, tab router & global keyboard bindings
│   └── index.css                   # Theme tokens, density classes & Tailwind entry
├── Launch-Jira-Desktop.bat         # Windows auto-build & launch wrapper
├── Launch-Jira-Desktop.command     # macOS auto-build & launch wrapper
├── package.json
├── tailwind.config.cjs
├── tsconfig.json
├── tsconfig.electron.json
└── vite.config.ts
```

---

## Development & Testing

### Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Build Electron bundles, start Vite on `127.0.0.1:5173`, and launch Electron with HMR. |
| `npm run dev:vite` | Run the Vite renderer standalone in a browser (Demo Workspace mode). |
| `npm run build` | Build production renderer (`dist/`) and Electron (`dist-electron/`) bundles. |
| `npm run build:electron` | Bundle `electron/main.ts` and `electron/preload.ts` via `esbuild`. |
| `npm run icons` | Regenerate `.png`, `.ico`, `.icns`, and macOS menu bar template icons in `build/`. |
| `npm run dist:mac` | Build separate macOS Apple Silicon (`arm64`) and Intel (`x64`) `.dmg` & `.zip` packages. |
| `npm run dist:win` | Build Windows NSIS installer and portable `.exe`. |
| `npm run start` | Launch the production Electron application from built bundles. |
| `npm run typecheck` | Run TypeScript strict type-checking across both renderer and Electron configs. |
| `npm test` | Run the Vitest unit test suite. |

### Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Desktop Runtime** | Electron `45`, Node.js, `esbuild` |
| **Frontend & State** | React `18`, TypeScript `5.7`, Zustand `5`, Vite `6` |
| **Styling & Visualization** | Tailwind CSS `3.4`, Lucide React, Recharts `2.15`, custom SVG topology graph |
| **Verification** | Vitest `5`, TypeScript (`tsc --noEmit`) |

### Automated Checks

```powershell
# Run the full unit test suite (17 test files, 141 tests)
npm test

# Type-check both renderer and Electron main/preload sources
npm run typecheck
```

Unit tests cover the client-side JQL & AQL query engine, Jira Cloud API client mapping, Live Watch delta polling & filtering, Assets attribute/reference utilities, attachment classification & ADF media matching, My Work attention & activity scoring, dynamic issue field utilities, workspace badge counts, and tab state management.
