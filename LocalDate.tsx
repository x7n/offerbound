import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

const LocalDate = createContext("");

export function useLocalDate() {
  return useContext(LocalDate);
}

export function LocalDateProvider({ children }: { children: ReactNode }) {
  const [date, setDate] = useState(() => new Date().toLocaleDateString("sv-SE"));
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setDate(now.toLocaleDateString("sv-SE"));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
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
  return <LocalDate.Provider value={date}>{children}</LocalDate.Provider>;
}
