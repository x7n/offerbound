import {
  createContext,
  useContext,
  useLayoutEffect,
  type Dispatch,
  type SetStateAction,
} from "react";

// Some editor forms collect text locally until their own Save button is used.
export const Unfinished = createContext<Dispatch<
  SetStateAction<number>
> | null>(null);

export function useUnfinished(dirty: boolean) {
  const pending = useContext(Unfinished);
  useLayoutEffect(() => {
    if (!pending || !dirty) return;
    pending((count) => count + 1);
    return () => pending((count) => count - 1);
  }, [pending, dirty]);
}
