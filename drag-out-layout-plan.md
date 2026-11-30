# Enhance Drag Out Layout — More Detachable Panels

## Goal
Extend the existing Photoshop-style "Drag Out" panel system to cover additional panels beyond the currently supported **Sidebar** and **Diff View**. The goal is to make the following panels detachable via drag-or-click into floating popup windows:

1. **Repository List** (docked sidebar) — upgrade from toggle-only to full detach
2. **Commit Message Area** (bottom of Changes sidebar)
3. **History Commit Details** (the commit details pane in History tab)

Each new detachable panel will follow the same pattern already established by the existing `DetachedPanel` + `DraggablePanelBar` infrastructure.

## Current State

The popout system is already built and functional with four components in `app/src/ui/popout/`:

| Component | Purpose |
|---|---|
| `DetachedPanel` | Wraps content; uses `window.open()` + React portals to render in floating popup |
| `DraggablePanelBar` | Makes a panel's header bar draggable for tear-off |
| `DragHandleOut` | Standalone drag handle with threshold-based detach |
| `PopoutControls` | Combines drag handle + 1-click pop-out button |

**Currently detachable:**
- **Sidebar** (Changes/History tabs) — via `DraggablePanelBar` on tab bar + `DetachedPanel` wrapper in [repository.tsx](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/repository.tsx#L470-L496)
- **Diff View** — via `DraggablePanelBar` on `DiffHeader` + `DetachedPanel` wrapper in [repository.tsx](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/repository.tsx#L731-L743)

**Partially integrated (toggle only):**
- **Repository List** — `DraggablePanelBar` on docked panel bar in [app.tsx](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/app.tsx#L3546-L3555), but only toggles dock/undock (not a floating window)

```mermaid
flowchart LR
  subgraph Current["Current State"]
    A["Sidebar<br/>(Changes/History)"] -- "DetachedPanel ✅" --> F1["Floating Window"]
    B["Diff View"] -- "DetachedPanel ✅" --> F2["Floating Window"]
    C["Repository List"] -- "Toggle Only ⚠️" --> D["Dock/Undock"]
    E["Commit Message"] -- "Not detachable ❌" --> X1["Stuck in sidebar"]
    G["History Details"] -- "Not detachable ❌" --> X2["Stuck in content"]
  end
```

## Proposed Changes

### 1. Repository List — Full Floating Detach

Currently the docked repository list in [app.tsx L3529-3558](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/app.tsx#L3529-L3558) uses `DraggablePanelBar` but only toggles the dock state. We'll wrap it in a `DetachedPanel` so dragging it out opens a true floating window.

#### [MODIFY] app/src/ui/app.tsx

**State additions** (in `IAppState` or local state):
```tsx
// Add to App component state or IAppState
isRepositoryListDetached: boolean
repositoryListDetachPosition?: { readonly x: number; readonly y: number }
```

**New handlers:**
```tsx
private onDetachRepositoryList = (screenX?: number, screenY?: number) => {
  this.setState({
    isRepositoryListDetached: true,
    repositoryListDetachPosition:
      screenX !== undefined && screenY !== undefined
        ? { x: screenX, y: screenY }
        : undefined,
  })
  // If docked, undock first
  if (this.state.isRepositoryListDocked) {
    this.props.dispatcher.setRepositoryListDocked(false)
    this.props.dispatcher.closeFoldout(FoldoutType.Repository)
  }
}

private onReattachRepositoryList = () => {
  this.setState({
    isRepositoryListDetached: false,
    repositoryListDetachPosition: undefined,
  })
}
```

**Render changes** — wrap the docked repository list sidebar in `DetachedPanel`:
```tsx
private renderDockedRepositoryList(): JSX.Element | null {
  if (!this.state.isRepositoryListDocked && !this.state.isRepositoryListDetached) {
    return null
  }

  if (this.state.isRepositoryListDetached) {
    return (
      <DetachedPanel
        id="repository-list"
        title="Repository List"
        isDetached={true}
        onReattach={this.onReattachRepositoryList}
        initialPosition={this.state.repositoryListDetachPosition}
        icon={octicons.repo}
        placeholderDescription="Repository list is in a separate floating window."
        className="repository-list-panel"
      >
        {this.renderRepositoryList(true)}
      </DetachedPanel>
    )
  }

  // Existing docked rendering with DraggablePanelBar
  const width = clamp(this.state.dockedRepositoryListWidth)
  return (
    <Resizable ...>
      <DraggablePanelBar
        label="Repository List"
        onDragOut={this.onDetachRepositoryList}  // Changed from toggle
        className="docked-panel-bar"
      >
        ...
      </DraggablePanelBar>
      {this.renderRepositoryList(true)}
    </Resizable>
  )
}
```

---

### 2. Commit Message Area — Detachable

The commit message + file list area is rendered inside `ChangesSidebar` ([sidebar.tsx L442-561](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/changes/sidebar.tsx#L442-L561)). The commit message is part of `FilterChangesList`. We'll add an `onDetachCommitArea` callback and wrap the commit area in `DetachedPanel`.

#### [MODIFY] app/src/ui/changes/sidebar.tsx

**New prop and state:**
```tsx
interface IChangesSidebarProps {
  // ... existing props
  readonly onDetachCommitArea?: (screenX?: number, screenY?: number) => void
}
```

**Render** — wrap the commit message portion. The `FilterChangesList` component handles both the file list and commit message together. We'll add a `DraggablePanelBar` above the commit area section or above the entire Changes panel. Since the commit area is tightly coupled inside `FilterChangesList`, the cleanest approach is to add the drag bar as a wrapper in `repository.tsx` where the sidebar contents are rendered.

#### [MODIFY] app/src/ui/repository.tsx

**New state:**
```tsx
interface IRepositoryViewState {
  // ... existing
  readonly isCommitAreaDetached: boolean
  readonly commitAreaPosition?: { readonly x: number; readonly y: number }
}
```

**Handlers:**
```tsx
private onDetachCommitArea = (screenX?: number, screenY?: number) => {
  this.setState({
    isCommitAreaDetached: true,
    commitAreaPosition:
      screenX !== undefined && screenY !== undefined
        ? { x: screenX, y: screenY }
        : undefined,
  })
}

private onReattachCommitArea = () => {
  this.setState({
    isCommitAreaDetached: false,
    commitAreaPosition: undefined,
  })
}
```

**Render** — wrap the Changes sidebar's commit message section in `DetachedPanel`:
```tsx
private renderChangesSidebar(): JSX.Element {
  // ... existing code for commit author, etc.
  return (
    <>
      <DetachedPanel
        id="commit-area"
        title="Commit Message"
        isDetached={this.state.isCommitAreaDetached}
        onReattach={this.onReattachCommitArea}
        initialPosition={this.state.commitAreaPosition}
        icon={octicons.gitCommit}
        placeholderDescription="Commit area is in a separate floating window."
        className="commit-area-panel"
      >
        <ChangesSidebar
          {...sidebarProps}
          onDetachCommitArea={this.onDetachCommitArea}
        />
      </DetachedPanel>
    </>
  )
}
```

**Add `DraggablePanelBar` in `FilterChangesList` or `sidebar.tsx`** — a small bar above the commit message that says "Commit" with drag capability.

#### [MODIFY] app/src/ui/changes/filter-changes-list.tsx

Add a `DraggablePanelBar` wrapping the commit message section header with drag-to-detach:
```tsx
<DraggablePanelBar
  label="Commit Area"
  onDragOut={this.props.onDetachCommitArea}
  className="commit-area-drag-bar"
>
  {/* commit message header / area */}
</DraggablePanelBar>
```

---

### 3. History Commit Details — Detachable

The history commit details are rendered by `SelectedCommits` in [selected-commits.tsx](file:///d:/__Code/___Project/habuiquang2000/GitHubDesktop/app/src/ui/history/selected-commits.tsx). It already has `onDetachDiff` flowing through. We'll add a parallel `onDetachCommitDetails` for the commit summary area.

#### [MODIFY] app/src/ui/repository.tsx

**New state:**
```tsx
interface IRepositoryViewState {
  // ... existing
  readonly isCommitDetailsDetached: boolean
  readonly commitDetailsPosition?: { readonly x: number; readonly y: number }
}
```

**Handlers:**
```tsx
private onDetachCommitDetails = (screenX?: number, screenY?: number) => {
  this.setState({
    isCommitDetailsDetached: true,
    commitDetailsPosition:
      screenX !== undefined && screenY !== undefined
        ? { x: screenX, y: screenY }
        : undefined,
  })
}

private onReattachCommitDetails = () => {
  this.setState({
    isCommitDetailsDetached: false,
    commitDetailsPosition: undefined,
  })
}
```

#### [MODIFY] app/src/ui/history/selected-commits.tsx

**New prop:**
```tsx
interface ISelectedCommitsProps {
  // ... existing
  readonly onDetachCommitDetails?: (screenX?: number, screenY?: number) => void
}
```

**Render** — wrap the commit details summary (expandable summary) area:
```tsx
private renderCommitDetails() {
  return (
    <DetachedPanel
      id="commit-details"
      title="Commit Details"
      isDetached={this.state.isCommitDetailsDetached}
      onReattach={this.props.onReattachCommitDetails}
      initialPosition={this.state.commitDetailsPosition}
      icon={octicons.gitCommit}
      className="commit-details-panel"
    >
      <DraggablePanelBar
        label="Commit Details"
        onDragOut={this.props.onDetachCommitDetails}
        className="commit-details-drag-bar"
      >
        {/* commit summary / details header */}
      </DraggablePanelBar>
      {/* commit details content */}
    </DetachedPanel>
  )
}
```

---

### 4. Styles

#### [MODIFY] app/styles/ui/_detached-panel.scss

Add layout rules for the new detachable panels:

```scss
// Repository List floating panel
.repository-list-panel {
  &.detached-panel-container {
    // Placeholder sizing when detached
  }
}

// Commit area detached panel
.commit-area-panel {
  &.detached-panel-container {
    .detached-panel-placeholder {
      min-height: 120px;
      max-height: 200px;
    }
  }
}

.commit-area-drag-bar {
  display: flex;
  align-items: center;
  height: 29px;
  padding: 0 var(--spacing);
  border-top: 1px solid var(--box-border-color);
  flex-shrink: 0;
}

// Commit details detached panel
.commit-details-panel {
  &.detached-panel-container {
    .detached-panel-placeholder {
      min-height: 100px;
      max-height: 160px;
    }
  }
}

.commit-details-drag-bar {
  display: flex;
  align-items: center;
  height: 29px;
  padding: 0 var(--spacing);
  border-bottom: 1px solid var(--box-border-color);
  flex-shrink: 0;
}
```

#### [MODIFY] app/src/ui/popout/detached-panel.tsx

Add initial dimensions for the new panel IDs:

```tsx
function getInitialDimensions(id: string): { width: number; height: number } {
  // ... existing sidebar and diff cases
  if (id === 'repository-list') {
    return {
      width: Math.min(420, Math.max(320, winW - 60)),
      height: Math.min(600, Math.max(400, winH - 80)),
    }
  }
  if (id === 'commit-area') {
    return {
      width: Math.min(500, Math.max(360, winW - 60)),
      height: Math.min(400, Math.max(280, winH - 100)),
    }
  }
  if (id === 'commit-details') {
    return {
      width: Math.min(700, Math.max(500, winW - 60)),
      height: Math.min(500, Math.max(300, winH - 80)),
    }
  }
  // ... existing default
}
```

---

## Architecture Overview

```mermaid
flowchart TD
  subgraph MainWindow["Main Window (BrowserWindow)"]
    TB["Toolbar"]
    RL["Repository List<br/>DraggablePanelBar + DetachedPanel"]
    SB["Sidebar (Changes/History)<br/>DraggablePanelBar + DetachedPanel"]
    CA["Commit Area<br/>DraggablePanelBar + DetachedPanel"]
    DV["Diff View<br/>DraggablePanelBar + DetachedPanel"]
    CD["Commit Details<br/>DraggablePanelBar + DetachedPanel"]
  end

  RL -- "Drag Out" --> F1["🪟 Floating Repository List"]
  SB -- "Drag Out" --> F2["🪟 Floating Sidebar"]
  CA -- "Drag Out" --> F3["🪟 Floating Commit Area"]
  DV -- "Drag Out" --> F4["🪟 Floating Diff View"]
  CD -- "Drag Out" --> F5["🪟 Floating Commit Details"]

  F1 -- "Dock Back / Esc / Close" --> RL
  F2 -- "Dock Back / Esc / Close" --> SB
  F3 -- "Dock Back / Esc / Close" --> CA
  F4 -- "Dock Back / Esc / Close" --> DV
  F5 -- "Dock Back / Esc / Close" --> CD
```

## User Review Required

> [!IMPORTANT]
> **Panel Selection**: The plan covers 3 new detachable panels (Repository List, Commit Area, Commit Details). The Toolbar is intentionally excluded because it contains app-level navigation that should remain in the main window. If you want additional panels detachable, let me know.

> [!WARNING]
> **Commit Area Coupling**: The commit message area is tightly coupled with the file changes list inside `FilterChangesList`. Detaching it cleanly may require refactoring the component boundary to separate the commit message from the file list. The simplest approach wraps the entire `ChangesSidebar` as the detachable unit (not just the commit textarea). Alternatively, we can split `FilterChangesList` into two sub-components. Which approach do you prefer?

## Open Questions

> [!IMPORTANT]
> **Commit Area Granularity**: Should the "Commit Area" detach include:
> - **(A)** Just the commit message textarea + commit button, or
> - **(B)** The entire Changes sidebar content (file list + commit message) as one unit?
>
> Option A requires splitting `FilterChangesList`. Option B is simpler but essentially duplicates the existing sidebar detach.

## Verification Plan

### Automated Tests
```bash
# Build the project to verify TypeScript compiles cleanly
npm run compile:dev

# Run existing unit tests to catch regressions
npm run test:unit
```

### Manual Verification
1. **Repository List detach**: Drag the docked repository list bar outward → floating window should open with the full repository list
2. **Repository List re-dock**: Close the floating window or click "Dock Back" → list returns to main window
3. **Commit Area detach**: Drag the commit area drag bar → floating window with commit message
4. **Commit Details detach** (History tab): Drag the commit details bar → floating window
5. **Multi-panel detach**: Detach multiple panels simultaneously, verify each works independently
6. **Keyboard**: Press Escape in any floating window → panel docks back
7. **Theme consistency**: Verify dark/light theme propagates to all floating windows
8. **Window close**: Close main window → all floating panels should close too
