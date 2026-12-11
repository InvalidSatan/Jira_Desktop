# JIRA Desktop

An interactive, sleek Windows desktop workstation built with **Electron + React + TypeScript** for managing **Jira Cloud**, **Jira Software**, **Jira Service Management (JSM)**, and **JSM Assets / CMDB** outside of a browser.

## Key Capabilities

- **Personal Command Center (`My Work`)**: Unified inbox across *Assigned*, *Watching*, *Mentioned*, *Pending Approvals*, and *Recently Updated* with instant quick-capture, inline status transitions, and live worklog time tracking.
- **Executive Telemetry (`Analytics`)**: Sprint burndown, issue lifecycle distribution, team workload charts, SLA compliance, and CMDB health pulse.
- **Power JQL Explorer**: Client/live JQL query bar with syntax validation, saved views, multi-select bulk transitions/assignments, and CSV / JSON export.
- **Jira Software (`Boards`, `Backlog & Sprints`, `Roadmap Timeline`)**: Drag-and-drop Kanban & Scrum boards with WIP limits and swimlanes, sprint planning with inline story-point editing, and an interactive Epics Gantt roadmap.
- **Jira Service Management (`Service Queues`)**: Live ticking SLA countdown timers, breach detection, one-click Approval / Decline workflows, and *Internal Note* vs. *Reply to Customer* comment composer.
- **Assets & CMDB Topology (`Assets CMDB`)**: Hierarchical object schemas & types, AQL query bar, table/card views, inline attribute editor, and an interactive pan-and-zoom SVG **Dependency & Blast-Radius Graph** linking infrastructure CIs directly to Jira incidents.
- **Built-in Demo Workspace + Live Jira Cloud Sync**: Explore immediately with the interactive **NovaCorp Enterprise** demo dataset, or connect your live Atlassian Cloud site (`*.atlassian.net`) with Windows DPAPI encrypted API token storage (`Electron safeStorage`).

## Quick Start

```powershell
# 1. Install dependencies (already done if node_modules exists)
npm install

# 2. Launch in development mode (Vite HMR + Electron)
npm run dev

# 3. Or build production bundles & double-click Launch-Jira-Desktop.bat
npm run build
npm run start
```

## Connecting Live Jira Cloud

1. Open **Connections** in the sidebar.
2. Enter your Jira Cloud URL (e.g. `https://your-company.atlassian.net`), Atlassian account email, and an API token created at `https://id.atlassian.com/manage-profile/security/api-tokens`.
3. Click **Test Connection** — JIRA Desktop automatically verifies REST v3 (`/rest/api/3/myself`), discovers Agile boards, JSM Service Desks, and your JSM Assets `workspaceId`.
4. Click **Save & Sync Live**. Your API token is encrypted locally using Windows DPAPI via Electron `safeStorage` and never leaves the main process.

## Keyboard Shortcuts

- `Ctrl + K`: Global Command Palette (issues, CMDB assets, views, actions)
- `C`: Create New Issue
- `G` then `M / D / E / B / S / T / Q / A`: Navigate directly to views
- `?`: Open Keyboard Shortcuts Reference
- `Esc`: Close topmost drawer or modal
