import { notifyPlanChange, planKey, readWorkspace } from "./plan";
import { preferencesFrom, storedPreferences, zones, type Defaults } from "./preferences";
import { frequencies } from "./watches";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

const key = "offerbound.preferences.v1";

const LocalDate = createContext("");

const LocalTime = createContext("");

export function useLocalTime() {
  return useContext(LocalTime);
}

export function useLocalDate() {
  return useContext(LocalDate);
}

function read() {
  try {
    const plan = JSON.parse(localStorage.getItem(planKey) ?? "null");
    return plan?.defaults ? JSON.stringify(plan.defaults) : localStorage.getItem(key);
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

export function currentDefaults() {
  return preferencesFrom(read());
}

export function General() {
  const preferences = usePreferences();
  const [error, setError] = useState(false);
  function save(change: Partial<typeof preferences>) {
    try {
      const workspace = readWorkspace();
      if (!workspace) throw Error();
      const defaults = { ...currentDefaults(), ...change };
      if (workspace.plan.defaults) {
        // Change only the defaults. Parsing and saving a projection of the
        // full workspace would discard unknown fields from newer releases.
        const raw = localStorage.getItem(planKey);
        if (!raw || !workspace.isCurrent()) throw Error();
        const plan = JSON.parse(raw);
        localStorage.setItem(planKey, JSON.stringify({
          ...plan, defaults: { ...plan.defaults, ...defaults },
        }));
        notifyPlanChange();
      } else {
        const existing = storedPreferences(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({ ...existing, ...defaults }));
      }
      window.dispatchEvent(new Event("preferenceschange"));
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <section className="panel">
      <h2>General</h2>
      <p>
        Changes save automatically in this browser. The Today banner stays dark.
      </p>
      <div className="grid">
        <label>
          Appearance
          <select
            value={preferences.appearance}
            onChange={(e) => save({ appearance: e.target.value as Defaults["appearance"] })}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label>
          Workspace time zone
          <select
            value={preferences.timeZone}
            onChange={(e) => save({ timeZone: e.target.value })}
          >
            <option value="">Device time zone</option>
            {zones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </label>
        <label>
          Default frequency for new watches
          <select value={preferences.cadence}
            onChange={e => save({ cadence: e.target.value as Defaults["cadence"] })}>
            {Object.keys(frequencies).map(f => <option key={f}>{f}</option>)}
          </select>
        </label>
      </div>
      <small>
        Today is {useLocalDate()} for scheduling and new entries. Saved calendar
        dates stay fixed. Activity timestamps use device time.
      </small>
      {error && (
        <p role="alert">
          Could not save defaults. Check browser storage and try again.
        </p>
      )}
    </section>
  );
}

function workspaceDate(instant: Date, timeZone: string) {
  return instant.toLocaleDateString("sv-SE", {
    timeZone: timeZone || undefined,
  });
}

// URL intake can finish after midnight or a change in another tab.
export function currentWorkspaceDate() {
  const { timeZone } = preferencesFrom(read());
  return workspaceDate(new Date(), timeZone);
}

export function LocalDateProvider({ children }: { children: ReactNode }) {
  const { appearance, timeZone } = usePreferences();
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
      // Check on minute boundaries so zoned midnight also follows DST changes.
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
  const date = workspaceDate(now, timeZone);
  const time = now.toLocaleTimeString("en-GB", {
    timeZone: timeZone || undefined,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <LocalDate.Provider value={date}>
      <LocalTime.Provider value={time}>{children}</LocalTime.Provider>
    </LocalDate.Provider>
  );
}
