import { today, type EventItem, type Preset, type Task } from "../lib/api";
import { shiftDay } from "./periods";

export type AgendaItem = {
  preset: Preset;
  due_date: string;
  status: Task["status"];
  completion_event_id?: number | null;
  completion?: EventItem | null;
  version: number;
};

export function todayTaskWindow() {
  const day = today();
  return { from: shiftDay(day, -30), to: shiftDay(day, 1) };
}

export function openTodayTasks(
  tasks: Task[],
  agenda: AgendaItem[],
  { from, to }: { from: string; to: string },
) {
  return [...tasks, ...agenda]
    .filter((item): item is (Task | AgendaItem) & { due_date: string } =>
      item.status === "open" && item.due_date != null && item.due_date >= from && item.due_date < to,
    )
    .sort((a, b) => b.due_date.localeCompare(a.due_date));
}
