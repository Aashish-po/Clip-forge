import { useEffect, useSyncExternalStore } from "react";

interface UnsavedChangesOptions {
  warnOnNavigate?: boolean;
}

let editorDirty = false;
const listeners = new Set<() => void>();

function setEditorDirty(dirty: boolean): void {
  if (editorDirty === dirty) return;
  editorDirty = dirty;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getEditorDirty(): boolean {
  return editorDirty;
}

export function useEditorDirty(): boolean {
  return useSyncExternalStore(subscribe, getEditorDirty, () => false);
}

export function useUnsavedChanges(
  isDirty: boolean,
  options: UnsavedChangesOptions = {},
): void {
  useEffect(() => {
    setEditorDirty(isDirty);
    return () => setEditorDirty(false);
  }, [isDirty]);

  useEffect(() => {
    if (options.warnOnNavigate === false || !isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty, options.warnOnNavigate]);
}
