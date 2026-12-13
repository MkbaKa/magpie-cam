import { db, selection, selections, getIndex, recall } from "../cam/store.ts";
import { changedSelection, writeSelection } from "../cam/vendor/bridge.js";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
const token = randomBytes(24).toString("hex");
const allowed = new Set(["index.html", "style.css", "ui.js"]);
const json = (v: unknown) =>
  Response.json(v, { headers: { "Cache-Control": "no-store" } });
function state(thread: string) {
  const index = getIndex(thread),
    sel = selection(thread);
  const refs = new Map(
    (
      db
        .query("select slot,ref from occurrence where thread=?")
        .all(thread) as any[]
    ).map((x) => [x.slot, x.ref]),
  );
  return {
    auto: !!sel.auto,
    images: index.images.map((im: any) => ({
      id: im.id,
      ref: refs.get(im.id),
      kind: im.kind,
      turn: im.turn,
      bytes: im.bytes,
      width: im.width,
      height: im.height,
      name: im.name,
      compacted: im.compacted,
      notes: index.notes.get(im.id),
      locked: !im.replaceable,
      checked:
        !im.replaceable ||
        (sel.auto ? !!sel.pinned?.[im.key] : !sel.unchecked[im.key]),
    })),
  };
}
let touched = Date.now();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(req) {
    const url = new URL(req.url),
      path = url.pathname.slice(1) || "index.html";
    if (url.hostname !== "127.0.0.1")
      return new Response(null, { status: 403 });
    if (allowed.has(path))
      return new Response(Bun.file(join(import.meta.dir, path)), {
        headers: {
          "Content-Security-Policy":
            "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
          "Referrer-Policy": "no-referrer",
        },
      });
    if (
      req.headers.get("x-cam") !== token ||
      (req.headers.has("origin") && req.headers.get("origin") !== url.origin)
    )
      return new Response(null, { status: 403 });
    touched = Date.now();
    try {
      if (path === "list")
        return json({
          sessions: db
            .query(
              "select a.*, (select count(*) from occurrence where thread=a.thread) as images from activity a order by updated desc",
            )
            .all(),
          diagnostics: db.query("select * from diagnostics").all(),
        });
      if (path === "image") {
        const image = recall(url.searchParams.get("ref") || "");
        if (!/^image\/(png|jpeg|gif|webp|avif)$/i.test(image.mimeType))
          throw Error("无法预览此格式");
        return new Response(Buffer.from(image.data, "base64"), {
          headers: {
            "Content-Type": image.mimeType,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }
      if (path === "session" && req.method === "POST") {
        const { thread, action, id } = await req.json();
        if (!db.query("select thread from activity where thread=?").get(thread))
          throw Error("未知会话");
        if (action === "pause" || action === "resume")
          db.query("update activity set paused=? where thread=?").run(
            Number(action === "pause"),
            thread,
          );
        else if (action === "forget") {
          db.transaction(() => {
            db.query("delete from occurrence where thread=?").run(thread);
            db.query("delete from activity where thread=?").run(thread);
            db.run(
              "delete from media where ref not in (select ref from occurrence)",
            );
          })();
          return json({});
        } else if (action) {
          const index = getIndex(thread),
            sel = selection(thread);
          const change: any = { mode: sel.auto ? "auto" : "manual" };
          if (action === "auto" || action === "manual")
            change.auto = action === "auto";
          else if (action === "check" || action === "uncheck")
            change[action] = [id];
          else if (action === "reset") {
            if (sel.auto)
              change.uncheck = index.images
                .filter((im: any) => im.replaceable)
                .map((im: any) => im.id);
            else change.checkAll = true;
          } else throw Error("未知操作");
          writeSelection(
            changedSelection(thread, index, sel, change),
            selections,
          );
        }
        return json(state(thread));
      }
      if (path === "quit" && req.method === "POST") {
        setTimeout(() => process.exit(), 150);
        return json({});
      }
      return new Response(null, { status: 404 });
    } catch {
      return new Response("会话或原图不可用，请刷新后重试。", { status: 400 });
    }
  },
});
const url = `http://127.0.0.1:${server.port}/#${token}`;
console.log(url);
if (!process.argv.includes("--no-open"))
  Bun.spawn(
    process.platform === "win32"
      ? ["rundll32.exe", "url.dll,FileProtocolHandler", url]
      : [process.platform === "darwin" ? "open" : "xdg-open", url],
  );
setInterval(() => {
  if (Date.now() - touched > 900000) process.exit();
}, 30000);
