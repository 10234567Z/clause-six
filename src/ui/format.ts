const indian = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
export function digits(value: string | number | bigint) {
  return indian.format(BigInt(value));
}
export function money(value: string | number | bigint) {
  return "₹" + digits(value);
}
export function paise(value: number) {
  return (
    (value < 0 ? "−" : "") +
    money(Math.floor(Math.abs(value) / 100)) +
    "." +
    String(Math.abs(value) % 100).padStart(2, "0")
  );
}
const days = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function day(date: string, withYear = true) {
  const result = days.format(new Date(date + "T00:00:00Z"));
  return withYear ? result : result.slice(0, result.lastIndexOf(" "));
}
export function prettySeconds(seconds: number) {
  return seconds < 60
    ? `${seconds.toFixed(1)} s`
    : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
}

// Format decimal ties consistently: 23/40 = 0.575 expected errors displays as 0.58.
const expected = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function expectedErrors(value?: number | null) {
  return value == null ? "—" : expected.format(value);
}
