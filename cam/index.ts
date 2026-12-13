import { recall, count } from "./store.ts";
import { outbound } from "./encoding.ts";
export const Cam = async () => ({
  tool: {
    cam_view_image: {
      description:
        "按图片旁边的召回码精确读取原图。ids 按顺序传入 IMG-001@R-xxxxxxxxxxxx 或 R-xxxxxxxxxxxx。不要只传 IMG 序号。",
      args: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "string" }, minItems: 1 },
        },
        required: ["ids"],
      },
      async execute({ ids }: { ids: string[] }) {
        if (!Array.isArray(ids) || !ids.length) throw Error("需要图片引用");
        const cache = new Map(),
          content: any[] = [];
        let ok = 0;
        for (const value of ids) {
          const match = /^(?:(IMG-\d{3,})@)?(R-[a-f0-9]{12,64})$/i.exec(
            String(value).trim(),
          );
          try {
            if (!match) throw Error("请使用图片旁的完整召回码");
            const ref = "R-" + match[2].slice(2).toLowerCase(),
              image = recall(ref, cache);
            const id = match[1]?.toUpperCase() || "IMG-000";
            content.push(
              { type: "text", text: `[图片 ${id} 取回的原图｜${ref}]` },
              outbound(image),
            );
            ok++;
          } catch (e) {
            content.push({ type: "text", text: String(e) });
          }
        }
        if (ok) count("recall");
        if (ok !== ids.length) count("missing");
        if (!ok) throw Error(content.map((x) => x.text).join("\n"));
        return { content };
      },
    },
  },
});
