const $ = (id) => document.getElementById(id);
async function load() {
  await magpie.ready;
  const o = (await magpie.options.get()) || {};
  $("enabled").checked = o.enabled !== false;
  $("auto").checked = o.auto !== false;
  $("timeout").value = (o.gatewayTimeoutMs || 1000) / 1000;
  $("save").disabled = false;
}
$("save").onclick = async () => {
  if (!$("timeout").value || !$("timeout").reportValidity()) return;
  $("save").disabled = true;
  try {
    await magpie.options.set({
      ...(await magpie.options.get()),
      auto: $("auto").checked,
      enabled: $("enabled").checked,
      gatewayTimeoutMs: Number($("timeout").value) * 1000,
    });
    $("status").textContent = "已保存";
  } catch {
    $("status").textContent = "保存失败，请稍后重试";
  } finally {
    $("save").disabled = false;
  }
};
load().catch(() => {
  $("status").textContent = "请在 Magpie 插件页中打开";
});
