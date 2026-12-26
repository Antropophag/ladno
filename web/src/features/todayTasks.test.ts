import { afterEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../lib/api";
import { openTodayTasks, todayTaskWindow, type AgendaItem } from "./todayTasks";

describe("Today tasks", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("moves the 30 overdue days and today at Moscow midnight, including leap day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2028-02-29T20:59:59Z"));
    expect(todayTaskWindow()).toEqual({ from: "2028-01-30", to: "2028-03-01" });
    vi.setSystemTime(new Date("2028-02-29T21:00:00Z"));
    expect(todayTaskWindow()).toEqual({ from: "2028-01-31", to: "2028-03-02" });
  });

  it("keeps open dated tasks from both sources, newest first and one-offs first on ties", () => {
    const task = (id: number, due_date: string | null, status: Task["status"] = "open"): Task =>
      ({ id, due_date, status, version: 1 });
    const slot = (due_date: string, status: AgendaItem["status"] = "open"): AgendaItem => ({
      preset: { id: 1, title: "Полив", category_id: 1, mode: "base", unit: "раз", version: 1 },
      due_date, status, version: 1,
    });
    const tasks = [
      task(1, "2028-01-30"), task(2, "2028-01-31"), task(3, "2028-03-01"),
      task(4, "2028-03-02"), task(5, null), task(6, "2028-02-28", "done"),
      task(7, "2028-03-01", "skipped"),
    ];
    const slots = [
      slot("2028-01-30"), slot("2028-01-31"), slot("2028-02-29"), slot("2028-03-01"),
      slot("2028-03-02"), slot("2028-02-26", "skipped"), slot("2028-02-27", "done"),
    ];
    expect(openTodayTasks(tasks, slots, { from: "2028-01-31", to: "2028-03-02" })).toEqual([
      task(3, "2028-03-01"), slot("2028-03-01"), slot("2028-02-29"),
      task(2, "2028-01-31"), slot("2028-01-31"),
    ]);
  });
});
