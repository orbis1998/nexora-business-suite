import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { businesses as seedBusinesses, modulesByCategory } from "./demo-data";
import type { Business, ModuleDef, Row } from "./types";

// Local, in-memory demo store. Its API (list / add / update) mirrors what a Supabase-backed
// repository will expose, so pages won't change when real persistence is wired in.
interface Store {
  businesses: Business[];
  current: Business;
  setCurrentId: (id: string) => void;
  modules: ModuleDef[];
  addRow: (moduleId: string, row: Row) => void;
  updateRow: (moduleId: string, id: string, patch: Partial<Row>) => void;
  updateBusiness: (patch: Partial<Business>) => void;
}

const Ctx = createContext<Store | null>(null);

export function NexoraProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Business[]>(seedBusinesses);
  const [currentId, setCurrentId] = useState(seedBusinesses[0]!.id);
  const [data, setData] = useState<Record<string, ModuleDef[]>>(() =>
    Object.fromEntries(seedBusinesses.map((b) => [b.id, structuredClone(modulesByCategory[b.category])])),
  );
  const current = list.find((b) => b.id === currentId) ?? list[0]!;

  const value = useMemo<Store>(() => {
    const mapModule = (moduleId: string, fn: (m: ModuleDef) => ModuleDef) =>
      setData((d) => ({ ...d, [current.id]: (d[current.id] ?? []).map((m) => (m.id === moduleId ? fn(m) : m)) }));
    return {
      businesses: list,
      current,
      setCurrentId,
      modules: data[current.id] ?? [],
      addRow: (moduleId, row) => mapModule(moduleId, (m) => ({ ...m, rows: [row, ...m.rows] })),
      updateRow: (moduleId, id, patch) =>
        mapModule(moduleId, (m) => ({ ...m, rows: m.rows.map((r) => (r.id === id ? ({ ...r, ...patch } as Row) : r)) })),
      updateBusiness: (patch) => setList((l) => l.map((b) => (b.id === current.id ? { ...b, ...patch } : b))),
    };
  }, [list, current, data]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useNexora() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useNexora must be used inside NexoraProvider");
  return v;
}

/** Records the AI assistant is allowed to read: only from active, approved businesses. */
export function assistantCanUse(b: Business) {
  return b.active && b.status === "approved";
}
