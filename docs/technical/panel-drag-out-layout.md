# Photoshop-Style Panel Drag-Out Layout

## Goal

Let users tear the Repository Sidebar and Diff panel away from the main window,
move them independently, and dock them back with a clear visual preview. The
interaction should feel like dragging a panel tab in a desktop editor.

## Interaction

### Dragging a docked panel

- Start dragging from the panel's tab or title bar. Buttons, inputs, and other
  controls keep their normal click behavior.
- After a small movement threshold, show a translucent panel preview that tracks
  the pointer. Keep the original panel in place until the user releases the
  pointer.
- While the pointer is over a valid dock area, highlight the area that will
  receive the panel. Releasing outside the main window creates a floating
  window; releasing over a highlighted dock area docks the panel there.
- Escape cancels the active drag and leaves the panel in its original place.

### Floating panel

- A panel released outside the main window opens in a movable, resizable native
  window owned by the main window.
- The floating window shares the panel's existing application state, has a
  visible Dock Back control, and does not create a separate taskbar entry.
- Closing the floating window docks its panel back into the main window.
- Dragging the floating panel's title bar moves the window with the pointer.
  The edges of the main window become highlighted docking targets; releasing
  over one of them docks the panel back into the main layout.
- Docking animates the floating panel into the target, then fades and scales the
  restored docked panel into place. The target highlight remains visible during
  the transition.

### Main-window layout

- When a panel floats, remove its placeholder from the main layout and let the
  remaining panel expand into all available space.
- If the Diff panel floats, the Repository Sidebar uses the full main-window
  width. Its changed-files tree expands vertically, while commit controls stay
  at the bottom.
- If the Repository Sidebar floats, the main content uses the full main-window
  width.
- When both panels are docked, preserve the user's sidebar width and current
  panel arrangement.

## Visual behavior

- The drag preview follows the pointer without obscuring the drop target.
- Dock targets appear only while dragging and make the resulting layout obvious.
- A floating panel uses the same theme and panel content as the docked view.
- Re-docking restores the panel without losing selection, filters, or scroll
  position.

## Acceptance criteria

1. Dragging a panel tab away from the main window shows a live preview and
   opens a floating panel on release.
2. The floating panel can be moved and resized, has no extra taskbar entry, and
   can be docked using either its Dock Back control or a highlighted drop zone.
3. The main-window panel expands immediately when its neighbor floats.
4. The Sidebar's changed-files tree fills the vertical space above the commit
   controls when the Sidebar is floating.
5. Clicking controls does not start a drag, and Escape cancels a drag in
   progress.
6. Dropping a floating panel in a dock zone and using Dock Back both show a
   short transition without losing panel state.
