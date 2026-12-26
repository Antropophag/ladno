import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AllocationValue } from "../features/AllocationPicker";
import type { Me } from "./api";

export type PresetForm = {
  title: string;
  unit: string;
  description: string;
  category_id: string;
  mode: "base" | "extra";
  amount: string;
  beneficiary: string;
  allocation: AllocationValue;
  schedule: "none" | "weekly" | "monthly";
  weekdays: string[];
  monthday: number | string;
  favorite: boolean;
};

// Only these form values may survive a 401. Never copy DOM inputs, requests or Me.
type Draft = {
  shopping?: { name: string; quantity: string; note: string };
  task?: {
    preset: string | null;
    date: string;
    note: string;
    oneOff: boolean;
    title: string;
    category: string;
  };
  event?: {
    title: string;
    unit: string;
    category: string;
    mode: "base" | "extra";
    date: string;
    comment: string;
    amount: string;
    allocation: AllocationValue;
    beneficiary: number | "both" | null;
    idempotencyKey: string;
  };
  preset?: {
    form: PresetForm;
    baseVersion?: number;
    scheduleTouched: boolean;
    dynamicRecorder: boolean;
  };
};

type Interrupted = {
  userId: number;
  householdId: number;
  path: string;
  draft: Draft;
};

export function useSessionDraft(me: Me | undefined, path: string) {
  const active = useRef<Draft | null>(null);
  const [interrupted, setInterrupted] = useState<Interrupted | null>(null);
  const restored =
    interrupted && me &&
    interrupted.userId === me.user.id &&
    interrupted.householdId === me.household.id &&
    interrupted.path === path
      ? interrupted.draft
      : null;

  // The first authenticated render either seeds local state or discards the draft.
  useLayoutEffect(() => {
    if (me && interrupted) setInterrupted(null);
  }, [me, interrupted]);

  function clear() {
    active.current = null;
    setInterrupted(null);
  }
  const interrupt = useCallback(() => {
    if (me && active.current) {
      setInterrupted({
        userId: me.user.id,
        householdId: me.household.id,
        path,
        draft: active.current,
      });
    }
  }, [me, path]);
  return { active, restored, clear, interrupt, pending: !!interrupted };
}

export const SessionDraftContext =
  createContext<ReturnType<typeof useSessionDraft> | null>(null);

export function useRestoredDraft() {
  return useContext(SessionDraftContext)?.restored;
}

export function useActiveDraft(draft: Draft | null) {
  const session = useContext(SessionDraftContext);
  useLayoutEffect(() => {
    if (!session || !draft) return;
    session.active.current = draft;
    return () => {
      session.active.current = null;
    };
  }, [session, draft]);
}
