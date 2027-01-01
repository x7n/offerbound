import { readPlanStorage, readWorkspace, writeWorkspace } from "./plan";
import { preferencesFrom, storedPreferences, type Defaults } from "./preferences";
import { frequencies } from "./watches";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export const preferencesKey = "offerbound.preferences.v1";

const LocalDate = createContext("");

const LocalTime = createContext(0);

export function useLocalTime() {
  return useContext(LocalTime);
}

export function useLocalDate() {
  return useContext(LocalDate);
}

function read() {
  try {
    const plan = JSON.parse(readPlanStorage() || "null");
    const raw = localStorage.getItem(preferencesKey);
    // A restore publishes a new generation in the same write as the plan.
    // Later General edits stay in preferences and can never overwrite records.
    if (plan?.defaults && storedPreferences(raw).generation !== plan.defaults.generation)
      return JSON.stringify(plan.defaults);
    return raw;
  } catch {
    return null;
  }
}

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener("planchange", refresh);
  window.addEventListener("preferenceschange", refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener("planchange", refresh);
    window.removeEventListener("preferenceschange", refresh);
  };
}

export function usePreferences() {
  return preferencesFrom(useSyncExternalStore(subscribe, read, () => null));
}

const deviceDark = "(prefers-color-scheme: dark)";

function subscribeDevice(refresh: () => void) {
  const query = matchMedia(deviceDark);
  query.addEventListener("change", refresh);
  return () => query.removeEventListener("change", refresh);
}

// The resolved theme for embedded editors that cannot read our CSS tokens.
export function useEffectiveAppearance() {
  const { appearance } = usePreferences();
  const dark = useSyncExternalStore(subscribeDevice, () => matchMedia(deviceDark).matches, () => false);
  return appearance === "system" ? (dark ? "dark" : "light") : appearance;
}

export function currentDefaults() {
  return preferencesFrom(read());
}

export function General() {
  const preferences = usePreferences();
  const [error, setError] = useState(false);
  function save(change: Partial<typeof preferences>) {
    const workspace = readWorkspace();
    if (!workspace) return setError(true);
    const saved = writeWorkspace(() => {
      if (!workspace.isCurrent()) return;
      const defaults = { ...currentDefaults(), ...change };
      const existing = storedPreferences(localStorage.getItem(preferencesKey));
      const value = JSON.stringify({
        ...existing, ...defaults, generation: workspace.plan.defaults?.generation,
      });
      if (!workspace.isCurrent()) return;
      return {
        writes: [{ key: preferencesKey, value }],
        onCommit: () => window.dispatchEvent(new Event("preferenceschange")),
      };
    });
    if (typeof saved === "boolean") setError(!saved);
    else void saved.then(ok => setError(!ok));
  }
  return (
    <section className="panel preferences">
      <div className="setting-row">
        <div>
          <h2 id="appearance-label">Appearance</h2>
          <p>Choose how Offerbound looks.</p>
        </div>
        <select
          aria-labelledby="appearance-label"
          value={preferences.appearance}
          onChange={(e) => save({ appearance: e.target.value as Defaults["appearance"] })}
        >
          <option value="system">System</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </div>
      <div className="setting-row">
        <div>
          <label htmlFor="watch-frequency">Default frequency for new watches</label>
          <small>Today is {useLocalDate()} in this browser.</small>
        </div>
        <select id="watch-frequency" value={preferences.cadence}
          onChange={e => save({ cadence: e.target.value as Defaults["cadence"] })}>
          {Object.keys(frequencies).map(f => <option key={f}>{f}</option>)}
        </select>
      </div>
      {error && (
        <p role="alert">
          Could not save defaults. Check browser storage and try again.
        </p>
      )}
    </section>
  );
}

// URL intake can finish after local midnight.
export function currentLocalDate() {
  return new Date().toLocaleDateString("sv-SE");
}

export function LocalDateProvider({ children }: { children: ReactNode }) {
  const { appearance } = usePreferences();
  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
  }, [appearance]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const instant = new Date();
      setNow(instant);
      // Check on minute boundaries so local midnight also follows DST changes.
      timer = window.setTimeout(refresh, 60000 - (instant.getTime() % 60000));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  const date = now.toLocaleDateString("sv-SE");
  const minuteStart = Math.floor(now.getTime() / 60000) * 60000;
  return (
    <LocalDate.Provider value={date}>
      <LocalTime.Provider value={minuteStart}>
        {children}
      </LocalTime.Provider>
    </LocalDate.Provider>
  );
}
