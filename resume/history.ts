import { useEffect } from "react";
import { useRouter } from "next/router";

function navigationIndex() {
  const browser = window as Window & {
    navigation?: { currentEntry?: { index: number } };
  };
  return browser.navigation?.currentEntry?.index;
}

export function historyIndex(): number | undefined {
  return navigationIndex() ?? history.state?.offerboundIndex;
}

// Older browsers report a traversal only after it happens, without direction.
// Tag Pages Router entries so a cancelled Back or Forward can return to the
// editor without pushing a new entry and destroying the forward history.
export function useHistoryIndex() {
  const { events } = useRouter();
  useEffect(() => {
    if (navigationIndex() !== undefined) return;
    let index = 0;
    let key = history.state?.key;
    function remember() {
      const state = history.state;
      if (!state) return;
      if (state.offerboundIndex !== undefined) index = state.offerboundIndex;
      else {
        if (key !== state.key) index++;
        history.replaceState({ ...state, offerboundIndex: index }, "");
      }
      key = state.key;
    }
    remember();
    events.on("routeChangeComplete", remember);
    events.on("hashChangeComplete", remember);
    return () => {
      events.off("routeChangeComplete", remember);
      events.off("hashChangeComplete", remember);
    };
  }, [events]);
}
