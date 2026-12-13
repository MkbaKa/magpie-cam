const base = "../cam-code/plugin/src";
const files = {
  "adapters/codex/engine": ["rewriteCodexInput"],
  "adapters/codex/thread-index": [
    "loadThreadIndex",
    "imageData",
    "sideChatOrigin",
    "hasRollout",
    "recentFolders",
  ],
  "adapters/codex/selection": ["effectiveSelection"],
  "core/selection": ["readSelection", "writeSelection", "THREAD_ID"],
  "core/words": ["fetchedLabel"],
  "panel/panel-state": ["changedSelection"],
  "adapters/protocols/openai-responses/images": ["findImages"],
};
const result = await Bun.build({
  entrypoints: ["./bridge.ts"],
  outdir: "./cam/vendor",
  target: "bun",
  plugins: [
    {
      name: "cam-index",
      setup(b) {
        b.onLoad({ filter: /[\\/]core[\\/]paths\.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: (await Bun.file(path).text()).replace(
            "env.CAM_DATA_DIR?.trim()",
            'env.MAGPIE_CAM_HOME?.trim() || join(home, ".magpie-cam")',
          ),
        }));
        b.onLoad({ filter: /bridge\.ts$/ }, () => ({
          loader: "ts",
          contents: Object.entries(files)
            .map(
              ([path, n]) =>
                `export {${n.join(",")}} from '${base}/${path}.ts'`,
            )
            .join("\n"),
        }));
        b.onLoad({ filter: /[\\/]codex[\\/]engine\.ts$/ }, async ({ path }) => {
          let contents = await Bun.file(path).text();
          // Accept the already loaded index so the exact same occurrence IDs feed selection and recall.
          const signature = "forkedFrom: string | null): { changed: boolean;";
          if (!contents.includes(signature))
            throw Error("Check upstream CAM signature");
          contents = contents
            .replace(
              signature,
              "forkedFrom: string | null, prepared?: ThreadIndex): { changed: boolean;",
            )
            .replace(
              "try { index = loadThreadIndex",
              "try { index = prepared ?? loadThreadIndex",
            );
          return { contents, loader: "ts" };
        });
      },
    },
  ],
});
if (!result.success) throw result.logs;
