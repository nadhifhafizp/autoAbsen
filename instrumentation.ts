// Local development cron ticker so scheduled HH:MM times fire automatically in `npm run dev`.
export async function register() {
  if (
    process.env.NEXT_RUNTIME !== "nodejs" ||
    process.env.NODE_ENV !== "development"
  ) {
    return;
  }

  const g = globalThis as typeof globalThis & {
    __autoAbsenLocalCron?: ReturnType<typeof setInterval>;
  };
  if (g.__autoAbsenLocalCron) return;

  const port = process.env.PORT || "3000";
  g.__autoAbsenLocalCron = setInterval(() => {
    const secret = process.env.CRON_SECRET;
    fetch(`http://127.0.0.1:${port}/api/cron/absen`, {
      headers: secret ? { Authorization: `Bearer ${secret}` } : undefined,
    }).catch(() => {});
  }, 30_000);
}
