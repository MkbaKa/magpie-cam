import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { db, selections, home } from "../cam/store.ts";
import { THREAD_ID, writeSelection } from "../cam/vendor/bridge.js";
const [action, file] = process.argv.slice(2);
const tables = ["media", "occurrence", "activity", "diagnostics"];
function backup(path: string) {
  const rows = db.transaction(() =>
    Object.fromEntries(
      tables.map((t) => [t, db.query(`select * from ${t}`).values()]),
    ),
  )();
  const states = readdirSync(selections)
    .filter((f) => f.endsWith(".json") && THREAD_ID.test(f.slice(0, -5)))
    .map((f) => JSON.parse(readFileSync(join(selections, f), "utf8")));
  writeFileSync(path, JSON.stringify({ schema: 1, rows, states }), {
    flag: "wx",
    mode: 0o600,
  });
  console.log(path);
}
const stamp = () => join(home, `cam-${Date.now()}.json`);
if (action === "Backup") backup(file ? resolve(file) : stamp());
else if (action === "Restore") {
  if (!file || !existsSync(file)) throw Error("请指定备份文件");
  const { schema, rows, states } = JSON.parse(readFileSync(file, "utf8"));
  if (
    schema !== 1 ||
    !Array.isArray(states) ||
    !states.every(
      (s) =>
        typeof s.threadId === "string" &&
        THREAD_ID.test(s.threadId) &&
        s.unchecked,
    ) ||
    !tables.every((t) => Array.isArray(rows[t]))
  )
    throw Error("无效备份");
  backup(stamp());
  db.transaction(() => {
    for (const t of tables) {
      const cols = db.query(`pragma table_info(${t})`).all().length;
      const insert = db.query(
        `insert or replace into ${t} values (${Array(cols).fill("?").join(",")})`,
      );
      for (const row of rows[t]) insert.run(...row);
    }
  })();
  for (const state of states) writeSelection(state, selections);
  console.log("已合并索引与会话设置");
}
