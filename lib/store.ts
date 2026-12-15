import fs from "node:fs";
import path from "node:path";
import { Redis } from "@upstash/redis";
import { decryptText, encryptText } from "./crypto";

export type TokenStatus = "ACTIVE" | "EXPIRED";
export type ScheduleStatus = "PENDING" | "SUBMITTED" | "FAILED";

export interface UserRecord {
  participant_id: string;
  full_name: string | null;
  refresh_token: string;
  token_status: TokenStatus;
  submit_hour: number;
  submit_time?: string;
  notify_email?: string | null;
  updated_at: string;
}

export interface ScheduleItem {
  date: string;
  activity_log: string;
  lesson_learned: string;
  obstacles: string;
  target_time?: string;
  late_notified?: boolean;
  status: ScheduleStatus;
  submitted_at: string | null;
  last_error: string | null;
}

interface LocalStoreData {
  users: Record<string, UserRecord>;
  schedules: Record<string, Record<string, ScheduleItem>>;
}

const LOCAL_STORE_PATH = path.join(process.cwd(), ".local-store.json");

function hasUpstashEnv(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

let cachedRedis: Redis | null = null;
function getRedis(): Redis | null {
  if (hasUpstashEnv()) {
    cachedRedis ??= Redis.fromEnv();
    return cachedRedis;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "UPSTASH_REDIS_REST_URL dan UPSTASH_REDIS_REST_TOKEN wajib diset di environment production.",
    );
  }
  return null;
}

// Local JSON fallback allows `npm run dev` testing before Upstash Redis is provisioned.
function readLocalStore(): LocalStoreData {
  if (!fs.existsSync(LOCAL_STORE_PATH)) {
    return { users: {}, schedules: {} };
  }
  return JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8")) as LocalStoreData;
}

function writeLocalStore(data: LocalStoreData): void {
  const tmpPath = `${LOCAL_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmpPath, LOCAL_STORE_PATH);
}

export async function getUser(participantId: string): Promise<UserRecord | null> {
  const redis = getRedis();
  const user = !redis
    ? (readLocalStore().users[participantId] ?? null)
    : ((await redis.get<UserRecord>(`user:${participantId}`)) ?? null);
  if (!user) return null;
  try {
    return { ...user, refresh_token: decryptText(user.refresh_token) };
  } catch {
    // If APP_SECRET changed since this record was written, force clean re-login.
    return { ...user, refresh_token: "", token_status: "EXPIRED" };
  }
}

export async function saveUser(user: UserRecord): Promise<void> {
  const record: UserRecord = {
    ...user,
    refresh_token: encryptText(user.refresh_token),
  };
  const redis = getRedis();
  if (!redis) {
    const store = readLocalStore();
    store.users[user.participant_id] = record;
    writeLocalStore(store);
    return;
  }
  await redis.set(`user:${user.participant_id}`, record);
  await redis.sadd("users:index", user.participant_id);
}

export async function listUserIds(): Promise<string[]> {
  const redis = getRedis();
  if (!redis) {
    return Object.keys(readLocalStore().users);
  }
  return (await redis.smembers("users:index")) as string[];
}

export async function getSchedules(
  participantId: string,
): Promise<Record<string, ScheduleItem>> {
  const redis = getRedis();
  if (!redis) {
    return readLocalStore().schedules[participantId] ?? {};
  }
  return (
    (await redis.get<Record<string, ScheduleItem>>(
      `schedules:${participantId}`,
    )) ?? {}
  );
}

export async function upsertSchedules(
  participantId: string,
  items: ScheduleItem[],
): Promise<Record<string, ScheduleItem>> {
  const current = await getSchedules(participantId);
  for (const item of items) {
    current[item.date] = item;
  }

  const redis = getRedis();
  if (!redis) {
    const store = readLocalStore();
    store.schedules[participantId] = current;
    writeLocalStore(store);
    return current;
  }
  await redis.set(`schedules:${participantId}`, current);
  return current;
}

export async function deleteSchedule(
  participantId: string,
  date: string,
): Promise<Record<string, ScheduleItem>> {
  const current = await getSchedules(participantId);
  delete current[date];

  const redis = getRedis();
  if (!redis) {
    const store = readLocalStore();
    store.schedules[participantId] = current;
    writeLocalStore(store);
    return current;
  }
  await redis.set(`schedules:${participantId}`, current);
  return current;
}

export async function updateScheduleItem(
  participantId: string,
  item: ScheduleItem,
): Promise<void> {
  await upsertSchedules(participantId, [item]);
}

const localAbsenLocks = new Set<string>();

/**
 * Acquires a short-lived per-user execution lock to prevent concurrent
 * refresh_token rotation races between cron and manual submit.
 */
export async function acquireAbsenLock(
  participantId: string,
  ttlSeconds = 60,
): Promise<boolean> {
  const redis = getRedis();
  if (!redis) {
    if (localAbsenLocks.has(participantId)) return false;
    localAbsenLocks.add(participantId);
    return true;
  }
  const result = await redis.set(`lock:absen:${participantId}`, "1", {
    nx: true,
    ex: ttlSeconds,
  });
  return result === "OK";
}

export async function releaseAbsenLock(participantId: string): Promise<void> {
  const redis = getRedis();
  if (!redis) {
    localAbsenLocks.delete(participantId);
    return;
  }
  await redis.del(`lock:absen:${participantId}`);
}
