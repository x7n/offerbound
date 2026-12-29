import { useEffect } from "react";
import { useRouter } from "next/router";

function navigationIndex() {
  const browser = window as Window & {
    navigation?: { currentEntry?: { index: number } };
  };
  return browser.navigation?.currentEntry?.index;
}

const positions = new Map<string, number>();

export function historyIndex(): number | undefined {
  return navigationIndex() ?? positions.get(history.state?.key);
}

// Older browsers report a traversal only after it happens, without direction.
// Pages Router preserves an entry's key on traversal and replacement. Remember
// positions in memory so cancelling Back or Forward never needs a new entry.
export function useHistoryIndex() {
  const { events } = useRouter();
  useEffect(() => {
    if (navigationIndex() !== undefined) return;
    let index = -1;
    function traverse(event: PopStateEvent) {
      if (event.state === null && history.state?.key) {
        history.replaceState({ ...history.state, key: crypto.randomUUID() }, "");
        remember();
        return;
      }
      index = positions.get(event.state?.key) ?? index;
    }
    function remember() {
      const key = history.state?.key;
      if (!key) return;
      index = positions.get(key) ?? index + 1;
      positions.set(key, index);
    }
    remember();
    window.addEventListener("popstate", traverse);
    events.on("routeChangeComplete", remember);
    events.on("hashChangeComplete", remember);
    return () => {
      window.removeEventListener("popstate", traverse);
      events.off("routeChangeComplete", remember);
      events.off("hashChangeComplete", remember);
      positions.clear();
    };
  }, [events]);
}
