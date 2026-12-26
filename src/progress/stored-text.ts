/** One text in the browser's storage that components can follow. */
export interface StoredText {
  read: () => string;
  write: (text: string) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createStoredText(storageKey: string, initialText: string): StoredText {
  const listeners = new Set<() => void>();
  /** Used when the browser blocks localStorage, for example in private windows. */
  let fallbackText = initialText;

  return {
    read: () => {
      try {
        return localStorage.getItem(storageKey) ?? fallbackText;
      } catch {
        return fallbackText;
      }
    },
    write: (text) => {
      fallbackText = text;
      try {
        localStorage.setItem(storageKey, text);
      } catch {
        // The in-memory text above still works until the page is closed.
      }
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      window.addEventListener("storage", listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", listener);
      };
    },
  };
}
