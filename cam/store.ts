import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  loadThreadIndex,
  imageData,
  THREAD_ID,
  effectiveSelection,
  writeSelection,
} from "./vendor/bridge.js";

export const home =
  process.env.MAGPIE_CAM_HOME || join(homedir(), ".magpie-cam");
export const sessions = join(
  process.env.CODEX_HOME || join(homedir(), ".codex"),
  "sessions",
);
export const selections = join(home, "selection");
mkdirSync(selections, { recursive: true, mode: 0o700 });
export const db = new Database(join(home, "catalog.sqlite"), { create: true });
if ((db.query("PRAGMA user_version").get() as any).user_version > 1)
  throw Error("索引版本较新，请更新 CAM");
db.run("PRAGMA busy_timeout=1500");
db.run("PRAGMA journal_mode=WAL");
db.exec(`CREATE TABLE IF NOT EXISTS media(ref TEXT PRIMARY KEY,hash TEXT UNIQUE,digest TEXT UNIQUE,mime TEXT,size INTEGER);
CREATE TABLE IF NOT EXISTS occurrence(thread TEXT,slot TEXT,ref TEXT,PRIMARY KEY(thread,slot));
CREATE INDEX IF NOT EXISTS byRef ON occurrence(ref);
CREATE TABLE IF NOT EXISTS activity(thread TEXT PRIMARY KEY,updated INTEGER,calls INTEGER,before INTEGER,after INTEGER,elapsed INTEGER,paused INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS diagnostics(code TEXT PRIMARY KEY,total INTEGER,last INTEGER);
PRAGMA user_version=1;`);
export function count(code: string) {
  db.query(
    "INSERT INTO diagnostics VALUES(?,1,?) ON CONFLICT(code) DO UPDATE SET total=total+1,last=excluded.last",
  ).run(code, Date.now());
}
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export function getIndex(thread: string) {
  if (!THREAD_ID.test(thread)) throw Error("无效会话");
  return loadThreadIndex(sessions, thread);
}
export function selection(thread: string, automatic = true) {
  let sel = effectiveSelection(thread, sessions, selections);
  if (typeof sel.auto !== "boolean") {
    sel = { ...sel, auto: automatic, autoSince: new Date().toISOString() };
    writeSelection(sel, selections);
  }
  return sel;
}
// Store locators only. A digest lookup avoids re-reading large rollout records on warm requests.
export const catalog = db.transaction((index: any) => {
  const map = new Map<string, string>();
  for (const image of index.images) {
    let row: any = db
      .query("SELECT ref FROM media WHERE digest=?")
      .get(image.contentId);
    if (!row) {
      const data = imageData(index.items, image);
      if (!data) throw Error("原图暂不可读");
      const bytes = Buffer.from(data, "base64"),
        hash = sha(bytes);
      for (let n = 12; n <= 64; n += 4) {
        db.query("INSERT OR IGNORE INTO media VALUES(?,?,?,?,?)").run(
          "R-" + hash.slice(0, n),
          hash,
          image.contentId,
          image.mime || "image/png",
          bytes.length,
        );
        row = db.query("SELECT ref FROM media WHERE hash=?").get(hash);
        if (row) break;
      }
      if (!row) throw Error("全局图片编号冲突");
    }
    db.query(
      "INSERT INTO occurrence VALUES(?,?,?) ON CONFLICT(thread,slot) DO UPDATE SET ref=excluded.ref WHERE ref<>excluded.ref",
    ).run(index.threadId, image.id, row.ref);
    map.set(image.id, row.ref);
  }
  return map;
});
export function recall(ref: string, cache = new Map<string, any>()) {
  if (!/^R-[a-f0-9]{12,64}$/.test(ref)) throw Error("请使用占位符中的 R- 引用");
  const row: any = db.query("SELECT * FROM media WHERE ref=?").get(ref);
  if (!row) throw Error("未登记的图片 " + ref);
  for (const loc of db
    .query("SELECT thread,slot FROM occurrence WHERE ref=?")
    .all(ref) as any[]) {
    try {
      if (!cache.has(loc.thread)) cache.set(loc.thread, getIndex(loc.thread));
      const index = cache.get(loc.thread);
      const image =
        index.images.find(
          (x: any) => x.id === loc.slot && x.contentId === row.digest,
        ) ?? index.images.find((x: any) => x.contentId === row.digest);
      if (!image) continue;
      const data = imageData(index.items, image);
      if (data && sha(Buffer.from(data, "base64")) === row.hash)
        return { type: "image", data, mimeType: row.mime };
    } catch {
      continue;
    }
  }
  throw Error("找不到校验一致的会话原图 " + ref);
}
export function metric(
  thread: string,
  before: number,
  after: number,
  start: number,
) {
  db.query(
    `INSERT INTO activity(thread,updated,calls,before,after,elapsed) VALUES(?,?,1,?,?,?) ON CONFLICT(thread) DO UPDATE SET updated=excluded.updated,calls=calls+1,before=before+excluded.before,after=after+excluded.after,elapsed=excluded.elapsed`,
  ).run(
    thread,
    Date.now(),
    before,
    after,
    Math.round(performance.now() - start),
  );
}
