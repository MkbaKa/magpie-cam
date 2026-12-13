const $ = (id) => document.getElementById(id),
  token = location.hash.slice(1),
  mb = (n) => (n / 1048576).toFixed(2) + " MiB";
let active,
  data,
  version = 0,
  urls = [];
const el = (tag, t) => {
  const node = document.createElement(tag);
  node.textContent = t;
  return node;
};
async function api(path, body) {
  const r = await fetch("/" + path, {
    headers: { "x-cam": token },
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
  });
  if (!r.ok) throw Error(await r.text());
  return path.startsWith("image") ? r.blob() : r.json();
}
window.onunhandledrejection = (e) => {
  $("error").textContent = e.reason.message;
};
async function refresh(thread = active?.thread) {
  const seq = ++version,
    { sessions, diagnostics } = await api("list");
  if (seq !== version) return;
  $("error").textContent = "";
  $("threads").replaceChildren();
  active = sessions.find((s) => s.thread === thread) || sessions[0];
  const names = {
    recall: "召回成功",
    missing: "原图缺失",
    unbound: "未匹配会话",
    failure: "处理失败",
  };
  $("diag").textContent = diagnostics
    .map((d) => `${names[d.code] || d.code} ${d.total}`)
    .join(" · ");
  for (const s of sessions) {
    const b = el(
      "button",
      `${s.thread.slice(-10)} · ${s.images} 张${s.paused ? " · 已暂停" : ""}`,
    );
    b.title = s.thread;
    b.onclick = () => refresh(s.thread);
    if (s === active) b.className = "active";
    $("threads").append(b);
  }
  if (!active) return;
  $("title").textContent = active.thread;
  $("summary").textContent =
    `${active.calls} 次请求　图片编码体积 ${mb(active.before)} → ${mb(active.after)}　最近处理 ${active.elapsed} ms　${new Date(active.updated).toLocaleString()}`;
  $("actions").hidden = false;
  $("pause").textContent = active.paused ? "恢复处理" : "暂停处理";
  const d = await api("session", { thread: active.thread });
  if (seq !== version) return;
  data = d;
  render();
}
async function change(action, id) {
  const thread = active.thread;
  await api("session", { thread, action, id });
  if (action === "forget") return location.reload();
  if (active.thread === thread) await refresh(thread);
}
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries)
    if (isIntersecting) {
      observer.unobserve(target);
      api("image?ref=" + target.dataset.ref)
        .then((blob) => {
          if (target.isConnected) {
            target.src = URL.createObjectURL(blob);
            urls.push(target.src);
          }
        })
        .catch(() => (target.alt = "原图不可用"));
    }
});
function render() {
  if (!data) return;
  observer.disconnect();
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  $("grid").replaceChildren();
  $("auto").className = data.auto ? "active" : "";
  $("manual").className = !data.auto ? "active" : "";
  $("tip").textContent = data.auto
    ? "自动选图按 CAM 规则折叠，固定的图片始终保留。变更从下次请求生效。"
    : "手动模式只折叠你取消的图片。变更从下次请求生效。";
  for (const im of data.images) {
    const desc = [
      im.name,
      im.notes?.line,
      ...(im.notes?.ratings || []).map((x) => x.text),
    ]
      .filter(Boolean)
      .join(" · ");
    if (
      ![im.id, im.ref, desc]
        .join(" ")
        .toLowerCase()
        .includes($("search").value.toLowerCase()) ||
      ($("filter").value === "checked" && !im.checked) ||
      ($("filter").value === "compact" && !im.compacted)
    )
      continue;
    const card = el("article", ""),
      img = el("img", "");
    img.alt = im.id;
    img.dataset.ref = im.ref;
    img.onclick = () => {
      if (!img.src) return;
      document.querySelector("dialog img").src = img.src;
      document.querySelector("dialog").showModal();
    };
    observer.observe(img);
    const b = el(
      "button",
      im.locked
        ? "必须保留"
        : data.auto
          ? im.checked
            ? "取消固定"
            : "固定原图"
          : im.checked
            ? "取消选中"
            : "选中原图",
    );
    b.disabled = im.locked;
    b.onclick = () => change(im.checked ? "uncheck" : "check", im.id);
    card.append(
      img,
      el("b", `${im.id} · 第 ${im.turn ?? "—"} 轮`),
      el("p", desc || "暂无特征记录"),
      el(
        "small",
        `${im.ref || ""}　${im.width || "?"}×${im.height || "?"}　${mb(im.bytes)} ${im.compacted ? "已压缩" : ""}`,
      ),
      b,
    );
    $("grid").append(card);
  }
}
for (const a of ["auto", "manual", "reset"]) $(a).onclick = () => change(a);
$("forget").onclick = () => {
  if (
    confirm(
      "清除该会话的统计与索引？原始记录和选图设置保留，下次请求可重新建立索引。",
    )
  )
    change("forget");
};
$("pause").onclick = () => change(active.paused ? "resume" : "pause");
$("search").oninput = render;
$("filter").onchange = render;
$("refresh").onclick = () => refresh();
$("quit").onclick = async () => {
  await api("quit", {});
  document.body.textContent = "图库已退出。";
};
refresh();
