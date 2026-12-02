import { useEffect, useSyncExternalStore } from "react";

let hasDirtyEditor = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function setEditorDirty(next: boolean) {
  if (hasDirtyEditor === next) return;
  hasDirtyEditor = next;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot() {
  return hasDirtyEditor;
}

export function useUnsavedChanges(isDirty: boolean) {
  useEffect(() => {
    setEditorDirty(isDirty);
    return () => setEditorDirty(false);
  }, [isDirty]);

  useEffect(() => {
    if (!isDirty) return;
    const protectUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectUnload);
    return () => window.removeEventListener("beforeunload", protectUnload);
  }, [isDirty]);
}

export function useEditorDirty() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
