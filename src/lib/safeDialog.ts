/**
 * Safe HTMLDialogElement helpers for older Android / Facebook in-app WebViews
 * where showModal() / close() may be missing or throw InvalidStateError.
 */

export function safeShowModal(dialog: HTMLDialogElement | null): void {
  if (!dialog || dialog.open) return;
  try {
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
      return;
    }
  } catch {
    // Fall back to non-modal open attribute below (e.g., already open or unsupported WebView)
  }
  try {
    if (!dialog.hasAttribute("open")) {
      dialog.setAttribute("open", "");
    }
  } catch {
    // ignore
  }
}

export function safeCloseDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return;
  if (!dialog.open && !dialog.hasAttribute("open")) return;
  try {
    if (typeof dialog.close === "function") {
      dialog.close();
      return;
    }
  } catch {
    // Fall back to removing open attribute below
  }
  try {
    dialog.removeAttribute("open");
  } catch {
    // ignore
  }
}
