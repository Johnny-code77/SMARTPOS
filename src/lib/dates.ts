/** Date-range helpers. All "days" are calendar dates in the BUSINESS timezone (default Africa/Maseru), as YYYY-MM-DD strings. */
export type Preset = "today" | "7d" | "30d" | "month" | "year" | "custom";
export type Group = "day" | "week" | "month";
export const PRESETS: { value: Preset; label: string }[] = [
  { value: "today", label: "Today" }, { value: "7d", label: "Last 7 days" }, { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" }, { value: "year", label: "This year" }, { value: "custom", label: "Custom range" },
];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);
export const isIsoDate = (s: unknown): s is string => typeof s === "string" && ISO.test(s) && fromUtc(toUtc(s)) === s;
export const addDays = (iso: string, n: number) => fromUtc(new Date(toUtc(iso).getTime() + n * 86_400_000));
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b).getTime() - toUtc(a).getTime()) / 86_400_000);

export function todayIn(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function resolveRange(preset: string | undefined, tz: string, from?: string, to?: string, now = new Date()) {
  const today = todayIn(tz, now); let p: Preset = (PRESETS.some((x) => x.value === preset) ? preset : "7d") as Preset;
  let a = today, b = today;
  if (p === "7d") a = addDays(today, -6);
  else if (p === "30d") a = addDays(today, -29);
  else if (p === "month") a = `${today.slice(0, 7)}-01`;
  else if (p === "year") a = `${today.slice(0, 4)}-01-01`;
  else if (p === "custom") {
    if (isIsoDate(from) && isIsoDate(to)) { [a, b] = from <= to ? [from, to] : [to, from]; if (b > today) b = today; if (a > b) a = b; }
    else { p = "7d"; a = addDays(today, -6); }
  }
  if (daysBetween(a, b) > 731) a = addDays(b, -731);
  const span = daysBetween(a, b) + 1;
  const group: Group = span <= 31 ? "day" : span <= 140 ? "week" : "month";
  return { preset: p, from: a, to: b, group };
}
