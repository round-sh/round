"use client";

import * as React from "react";

import { runModel } from "@/lib/round/engine";
import type { EditableScenario } from "@/lib/round/serialize";
import type {
  Founder,
  Grant,
  Investment,
  Round,
  RoundModel,
  ScenarioInput,
  SpendItem,
} from "@/lib/round/types";

interface RoundActions {
  saveScenario: (id: number, input: ScenarioInput) => Promise<void>;
  duplicateScenario: (id: number, name: string) => Promise<number | undefined>;
}

interface RoundContextValue {
  scenario: EditableScenario;
  model: RoundModel;
  scenarios: EditableScenario[];
  activeId: number;
  saving: boolean;
  setActiveId: (id: number) => void;
  /** Merge a partial patch into the active scenario (globals or whole lists). */
  update: (patch: Partial<ScenarioInput>) => void;
  setFounders: (rows: Founder[]) => void;
  setRounds: (rows: Round[]) => void;
  setInvestments: (rows: Investment[]) => void;
  setGrants: (rows: Grant[]) => void;
  setSpend: (rows: SpendItem[]) => void;
  modelFor: (id: number) => RoundModel | null;
  duplicate: (name: string) => Promise<void>;
}

const RoundContext = React.createContext<RoundContextValue | null>(null);

export function useRound(): RoundContextValue {
  const ctx = React.useContext(RoundContext);
  if (!ctx) throw new Error("useRound must be used within <RoundProvider>");
  return ctx;
}

const DEBOUNCE_MS = 500;

export function RoundProvider({
  initialScenarios,
  defaultId,
  actions,
  children,
}: {
  initialScenarios: EditableScenario[];
  defaultId: number;
  actions: RoundActions;
  children: React.ReactNode;
}) {
  const [byId, setById] = React.useState<Record<number, EditableScenario>>(() =>
    Object.fromEntries(initialScenarios.map((s) => [s.id, s])),
  );
  const [order, setOrder] = React.useState<number[]>(() => initialScenarios.map((s) => s.id));
  const [activeId, setActiveId] = React.useState<number>(defaultId);
  const [saving, setSaving] = React.useState(false);

  const timer = React.useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const inflight = React.useRef(0);

  const scheduleSave = React.useCallback(
    (next: EditableScenario) => {
      clearTimeout(timer.current[next.id]);
      timer.current[next.id] = setTimeout(() => {
        inflight.current += 1;
        setSaving(true);
        void Promise.resolve(actions.saveScenario(next.id, next)).finally(() => {
          inflight.current -= 1;
          if (inflight.current <= 0) setSaving(false);
        });
      }, DEBOUNCE_MS);
    },
    [actions],
  );

  const scenario = byId[activeId] ?? byId[defaultId] ?? initialScenarios[0];

  const update = React.useCallback(
    (patch: Partial<ScenarioInput>) => {
      setById((prev) => {
        const cur = prev[activeId];
        const next = { ...cur, ...patch };
        scheduleSave(next);
        return { ...prev, [activeId]: next };
      });
    },
    [activeId, scheduleSave],
  );

  const setFounders = React.useCallback((rows: Founder[]) => update({ founders: rows }), [update]);
  const setRounds = React.useCallback((rows: Round[]) => update({ rounds: rows }), [update]);
  const setInvestments = React.useCallback((rows: Investment[]) => update({ investments: rows }), [update]);
  const setGrants = React.useCallback((rows: Grant[]) => update({ grants: rows }), [update]);
  const setSpend = React.useCallback((rows: SpendItem[]) => update({ spend: rows }), [update]);

  const duplicate = React.useCallback(
    async (name: string) => {
      const newId = await actions.duplicateScenario(activeId, name);
      if (newId == null) return;
      const copy: EditableScenario = { ...byId[activeId], id: newId, name, isDefault: false };
      setById((prev) => ({ ...prev, [newId]: copy }));
      setOrder((prev) => [...prev, newId]);
      setActiveId(newId);
    },
    [activeId, byId, actions],
  );

  const model = React.useMemo(() => runModel(scenario), [scenario]);
  // Cache keyed by scenario object identity — a new object only appears on edit,
  // so this versions itself and old entries are GC'd (no JSON.stringify per call).
  const cache = React.useRef<WeakMap<EditableScenario, RoundModel>>(new WeakMap());
  const modelFor = React.useCallback(
    (id: number) => {
      const s = byId[id];
      if (!s) return null;
      if (id === activeId) return model;
      const hit = cache.current.get(s);
      if (hit) return hit;
      const m = runModel(s);
      cache.current.set(s, m);
      return m;
    },
    [byId, activeId, model],
  );

  const scenarios = React.useMemo(() => order.map((id) => byId[id]).filter(Boolean), [order, byId]);

  const value: RoundContextValue = {
    scenario,
    model,
    scenarios,
    activeId,
    saving,
    setActiveId,
    update,
    setFounders,
    setRounds,
    setInvestments,
    setGrants,
    setSpend,
    modelFor,
    duplicate,
  };

  return <RoundContext.Provider value={value}>{children}</RoundContext.Provider>;
}
