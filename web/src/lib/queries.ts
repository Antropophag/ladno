import { useQueryClient } from "@tanstack/react-query";

export const qk = {
  me: ["me"],
  presets: ["presets"],
  events: ["events"],
  tasks: ["tasks"],
  shopping: ["shopping"],
  categories: ["categories"],
  proposals: ["proposals"],
} as const;

export function useInvalidate(...keys: (readonly string[])[]) {
  const qc = useQueryClient();
  return () => [...keys, ["activity"]].forEach((k) => qc.invalidateQueries({ queryKey: k }));
}
