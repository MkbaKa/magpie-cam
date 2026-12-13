// @bun
// ../cam-code/plugin/src/core/diagnostic-log.ts
var MIB = 1024 * 1024;
var POLICIES = {
  proxy: { activeBytes: 4 * MIB, archiveBytes: 28 * MIB, archiveName: /^\d{4}-\d{2}-\d{2}(?:\.\d+-[0-9a-f-]{36})?\.jsonl$/ },
  "plugin-server": { activeBytes: 2 * MIB, archiveBytes: 6 * MIB, archiveName: /^plugin-server\.\d+-[0-9a-f-]{36}\.jsonl$/ }
};
var lastSweep = new Map;

// ../cam-code/plugin/src/core/paths.ts
import { homedir } from "os";
import { join } from "path";
function dataDir(env = process.env, platform = process.platform, home = homedir()) {
  const chosen = env.MAGPIE_CAM_HOME?.trim() || join(home, ".magpie-cam");
  if (chosen)
    return chosen;
  if (platform === "win32")
    return join(home, ".codex-attachment-manager");
  if (platform === "darwin")
    return join(home, "Library", "Application Support", "codex-attachment-manager");
  return join(env.XDG_DATA_HOME || join(home, ".local", "share"), "codex-attachment-manager");
}
var selectionDirOf = (root = dataDir()) => join(root, "selection");

// ../cam-code/plugin/src/core/engine/transport.ts
var HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "te", "trailer", "upgrade", "host"]);
var MAX_BODY_DECODE_BYTES = 128 * 1024 * 1024;
function hasUnsafeInteger(json) {
  const tokens = /"|(?<![\d.eE+-])(-?\d+)(?![.\deE])/g;
  const stringDelimiters = /["\\]/g;
  for (let token = tokens.exec(json);token; token = tokens.exec(json)) {
    if (token[0] === '"') {
      stringDelimiters.lastIndex = tokens.lastIndex;
      for (let delimiter = stringDelimiters.exec(json);delimiter; delimiter = stringDelimiters.exec(json)) {
        if (delimiter[0] === '"')
          break;
        stringDelimiters.lastIndex++;
      }
      tokens.lastIndex = stringDelimiters.lastIndex || json.length;
    } else if (token[1] && !Number.isSafeInteger(Number(token[1]))) {
      return true;
    }
  }
  return false;
}

// ../cam-code/plugin/src/adapters/codex/language.ts
import { readFileSync as readFileSync2 } from "fs";
import { join as join4 } from "path";

// ../cam-code/plugin/src/core/language.ts
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "fs";
import { dirname, join as join2 } from "path";
function langOf(tag) {
  if (typeof tag !== "string")
    return null;
  const value = tag.trim().toLowerCase();
  if (!value || value === "c" || value === "posix" || value.startsWith("c."))
    return null;
  return value.startsWith("zh") ? "zh" : "en";
}
function systemLang(env = process.env) {
  if (env.CAM_LANG === "zh" || env.CAM_LANG === "en")
    return env.CAM_LANG;
  for (const name of ["LC_ALL", "LC_MESSAGES", "LANG"]) {
    const lang = langOf(env[name]);
    if (lang)
      return lang;
  }
  return langOf(Intl.DateTimeFormat().resolvedOptions().locale) ?? "en";
}
var languageFileOf = (root = dataDir()) => join2(root, "language.json");
var cache = null;
function storedLang(file = languageFileOf()) {
  try {
    const { mtimeMs } = statSync(file);
    if (cache?.file === file && cache.mtimeMs === mtimeMs)
      return cache.value;
    const raw = JSON.parse(readFileSync(file, "utf8"));
    const lang = raw?.lang === "zh" || raw?.lang === "en" ? raw.lang : null;
    const value = lang ? { lang, source: raw.source === "codex" ? "codex" : "system", at: String(raw.at ?? ""), ..."codexLocale" in raw ? { codexLocale: typeof raw.codexLocale === "string" ? raw.codexLocale : null } : {} } : null;
    cache = { file, mtimeMs, value };
    return value;
  } catch {
    return null;
  }
}
function currentLang(file = languageFileOf(), uiLocale = null) {
  const fixed = process.env.CAM_LANG;
  if (fixed === "zh" || fixed === "en")
    return fixed;
  const codexLocale = uiLocale;
  const stored = storedLang(file);
  if (stored?.source === "codex" && stored.codexLocale === codexLocale)
    return stored.lang;
  return langOf(codexLocale) ?? stored?.lang ?? systemLang();
}

// ../cam-code/plugin/src/adapters/codex/codexconfig.ts
import { homedir as homedir2 } from "os";
import { join as join3, resolve } from "path";
function parts(text) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = bom ? text.slice(1) : text;
  return { bom, body, eol: body.includes(`\r
`) ? `\r
` : `
` };
}
var isTable = (line) => /^\s*\[/.test(line);
function topLevelValue(lines, key) {
  let multiline = null;
  for (const line of lines) {
    const inside = multiline !== null;
    const scanned = scanLine(line, multiline);
    multiline = scanned.multiline;
    if (inside)
      continue;
    if (isTable(scanned.code))
      return null;
    const match = scanned.code.match(new RegExp(`^\\s*${key.replaceAll(".", "\\.")}\\s*=\\s*(.+?)\\s*$`));
    if (match)
      return match[1];
  }
  return null;
}
function stringValue(text) {
  if (/^'[^']*'$/.test(text))
    return text.slice(1, -1);
  if (!/^"(?:[^"\\]|\\.)*"$/.test(text))
    return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function scanLine(line, multiline) {
  for (let i = 0;i < line.length; i++) {
    if (multiline) {
      const at = line.indexOf(multiline, i);
      if (at < 0)
        return { code: line, multiline };
      i = at + 2;
      multiline = null;
    } else if (line[i] === "#")
      return { code: line.slice(0, i), multiline };
    else if (line.startsWith('"""', i) || line.startsWith("'''", i)) {
      multiline = line.slice(i, i + 3);
      i += 2;
    } else if (line[i] === '"' || line[i] === "'") {
      const quote = line[i];
      while (++i < line.length) {
        if (quote === '"' && line[i] === "\\")
          i++;
        else if (line[i] === quote)
          break;
      }
    }
  }
  return { code: line, multiline };
}
function sqliteHome(home, config) {
  const raw = topLevelValue(parts(config).body.split(/\r?\n/), "sqlite_home");
  if (raw === null)
    return process.env.CODEX_SQLITE_HOME?.trim() || home;
  const configured = stringValue(raw);
  if (!configured)
    throw new Error("invalid sqlite_home in Codex config");
  return resolve(home, configured);
}
function codexHome() {
  return process.env.CODEX_HOME?.trim() || join3(homedir2(), ".codex");
}

// ../cam-code/plugin/src/adapters/codex/language.ts
var codexUiFileOf = (home = codexHome()) => join4(home, "computer-use", "config.json");
function codexUiLocale(file = codexUiFileOf()) {
  try {
    const locale = JSON.parse(readFileSync2(file, "utf8"))?.locale;
    return typeof locale === "string" && locale.trim() ? locale.trim() : null;
  } catch {
    return null;
  }
}
var currentLang2 = (file = languageFileOf(), setting = codexUiFileOf()) => currentLang(file, codexUiLocale(setting));

// ../cam-code/plugin/src/adapters/codex/selection.ts
import { existsSync as existsSync3 } from "fs";

// ../cam-code/plugin/src/core/selection.ts
import { existsSync, mkdirSync as mkdirSync2, readFileSync as readFileSync3, renameSync as renameSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "fs";
import { join as join5 } from "path";
var selectionDir = selectionDirOf();
var THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
var SESSION_KEY = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/;
var cache2 = new Map;
function fileFor(threadId, dir) {
  if (!SESSION_KEY.test(threadId))
    throw new Error(`not a thread id: ${threadId}`);
  return join5(dir, `${threadId}.json`);
}
function readSelection(threadId, dir = selectionDir) {
  const file = fileFor(threadId, dir);
  if (!existsSync(file))
    return { threadId, unchecked: {} };
  const { mtimeMs, size } = statSync2(file);
  const known = cache2.get(file);
  if (known && known.mtimeMs === mtimeMs && known.size === size)
    return known.selection;
  const selection = JSON.parse(readFileSync3(file, "utf8"));
  cache2.set(file, { mtimeMs, size, selection });
  return selection;
}
function writeSelection(selection, dir = selectionDir) {
  const file = fileFor(selection.threadId, dir);
  mkdirSync2(dir, { recursive: true });
  writeFileSync2(`${file}.tmp`, JSON.stringify(selection, null, 2));
  renameSync2(`${file}.tmp`, file);
}
var AUTO_DEFAULT = "auto-default.json";
var sinceOf = new Map;
function sinceIn(name, dir) {
  const key = join5(dir, name);
  const known = sinceOf.get(key);
  if (known)
    return known;
  try {
    const since = JSON.parse(readFileSync3(key, "utf8")).since;
    if (typeof since === "string")
      sinceOf.set(key, since);
    return typeof since === "string" ? since : null;
  } catch {
    return null;
  }
}
var autoDefaultSince = (dir = selectionDir) => sinceIn(AUTO_DEFAULT, dir);
function withAutoDefault(selection, startedAt, since) {
  if (typeof selection.auto === "boolean" || !since)
    return selection;
  const started = startedAt ?? new Date().toISOString();
  if (Date.parse(started) < Date.parse(since))
    return selection;
  return { ...selection, auto: true, autoSince: selection.autoSince ?? started };
}

// ../cam-code/plugin/src/adapters/codex/thread-index.ts
import { createHash as createHash3 } from "crypto";
import { closeSync as closeSync2, existsSync as existsSync2, openSync as openSync2, readdirSync, readFileSync as readFileSync5, readSync as readSync2, statSync as statSync3 } from "fs";
import { basename, dirname as dirname2, join as join7, relative, toNamespacedPath } from "path";
import { zstdDecompressSync } from "zlib";

// ../cam-code/plugin/src/core/images.ts
import { createHash } from "crypto";
var FETCHED_STATE = { zh: "\u53D6\u56DE\u7684\u539F\u56FE", en: "fetched original" };
var REF_HEX = "[0-9A-F]{24}";
var CORE_IMAGE_REF = new RegExp(`^${REF_HEX}$`);
var CORE_FETCH_ID = new RegExp(`^(IMG-\\d{3,})(?:-(${REF_HEX}))?$`);
var fetchedLine = (suffix) => new RegExp(`^\\[(?:\u56FE\u7247|Image) (IMG-\\d{3,}${suffix}) (?:${FETCHED_STATE.zh}|${FETCHED_STATE.en})(?:\uFF5C| \\|)`);
var FETCHED_LINE = fetchedLine("");
var SCOPED_FETCHED_LINE = fetchedLine(`(?:-${REF_HEX})?`);
var fetchedIdIn = (text, allowRef = false) => (allowRef ? SCOPED_FETCHED_LINE : FETCHED_LINE).exec(text)?.[1] ?? null;
function baseName(path) {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
function imageSize(bytes) {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 2303741511)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length >= 10 && bytes.toString("ascii", 0, 3) === "GIF")
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  if (bytes.length >= 30 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    const chunk = bytes.toString("ascii", 12, 16);
    if (chunk === "VP8X")
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    if (chunk === "VP8 ")
      return { width: bytes.readUInt16LE(26) & 16383, height: bytes.readUInt16LE(28) & 16383 };
    if (chunk === "VP8L") {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 16383) + 1, height: (bits >> 14 & 16383) + 1 };
    }
    return null;
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 255)
        return null;
      const marker = bytes[offset + 1];
      if (marker === 255) {
        offset++;
        continue;
      }
      const length = bytes.readUInt16BE(offset + 2);
      if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker))
        return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5) };
      offset += 2 + length;
    }
  }
  return null;
}
var rememberImageDigest = (owner, digest) => {
  digests.set(owner, digest);
};
var knownImageDigest = (owner) => digests.get(owner);
var digests = new WeakMap;
function imageDigest(owner, value, mime) {
  const known = digests.get(owner);
  if (known)
    return known;
  const header = Buffer.from(value.slice(0, 96 * 1024), "base64");
  const size = imageSize(header);
  const result = { contentId: createHash("sha256").update(value).digest("hex"), mime, base64Chars: value.length, width: size?.width ?? null, height: size?.height ?? null };
  digests.set(owner, result);
  return result;
}

// ../cam-code/plugin/src/adapters/protocols/openai-responses/images.ts
var OPEN_TAG = /^<image name=(\[Image #\d+\]) path="(.*)">$/s;
var PDF_CAPTION = /^The next image shows (?:PDF page (\d+)|the PDF page) at the time of Comment \d+\./;
var BROWSER_CAPTION = /^The next image (?:shows the browser page at the time of|is untrusted page evidence from the browser page for) Comment \d+\./;
var PDF_PATH = /^PDF path: (.+)$/gm;
function partDigest(part) {
  if (part?.type !== "input_image" && part?.type !== "output_image")
    return null;
  if (typeof part.file_id === "string")
    return { contentId: `file:${part.file_id}`, mime: null, base64Chars: 0, width: null, height: null };
  const known = knownImageDigest(part);
  if (known)
    return known;
  const inline = typeof part.image_url === "string" ? /^data:([^;,]+);base64,/.exec(part.image_url) : null;
  return inline ? imageDigest(part, part.image_url.slice(inline[0].length), inline[1]) : null;
}
var IMAGE_FILE = /^[^\\/]+\.(?:png|jpe?g|gif|webp|bmp|tiff?|avif|heic)$/i;
var CLOSE = { "{": "}", "(": ")", "[": "]" };
var skipSpace = (source, i) => {
  while (i < source.length && /\s/.test(source[i]))
    i++;
  return i;
};
function readString(source, i) {
  const quote = source[i];
  let text = "";
  for (let j = i + 1;j < source.length; j++) {
    const ch = source[j];
    if (ch === "\\") {
      text += source[j + 1] ?? "";
      j++;
    } else if (ch === quote)
      return { end: j + 1, text };
    else if (quote === "`" && ch === "$" && source[j + 1] === "{") {
      j = skipBracket(source, j + 1) - 1;
      text = "";
    } else
      text += ch;
  }
  return { end: source.length, text };
}
function skipBracket(source, i) {
  const open = [CLOSE[source[i]]];
  for (let j = i + 1;j < source.length; j++) {
    const ch = source[j];
    if (ch === '"' || ch === "'" || ch === "`")
      j = readString(source, j).end - 1;
    else if (CLOSE[ch])
      open.push(CLOSE[ch]);
    else if (ch === open.at(-1)) {
      open.pop();
      if (!open.length)
        return j + 1;
    }
  }
  return source.length;
}
function nextComma(source, i, end) {
  for (let j = i;j < end; j++) {
    const ch = source[j];
    if (ch === '"' || ch === "'" || ch === "`")
      j = readString(source, j).end - 1;
    else if (CLOSE[ch])
      j = skipBracket(source, j) - 1;
    else if (ch === ",")
      return j;
  }
  return end;
}
function writtenName(expression) {
  let last = "";
  for (let i = 0;i < expression.length; i++) {
    const ch = expression[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const string = readString(expression, i);
      last = string.text;
      i = string.end - 1;
    } else if (ch === "?" || ch === "|" || ch === "&")
      return null;
  }
  const name = baseName(last);
  return IMAGE_FILE.test(name) ? name : null;
}
function viewName(source, at) {
  let i = skipSpace(source, at);
  if (source[i] !== "{")
    return null;
  const end = skipBracket(source, i) - 1;
  for (i++;i < end; i++) {
    i = skipSpace(source, i);
    let key = "";
    if (source[i] === '"' || source[i] === "'") {
      const string = readString(source, i);
      key = string.text;
      i = string.end;
    } else {
      const word = /^[\w$]+/.exec(source.slice(i, end))?.[0];
      if (!word)
        return null;
      key = word;
      i += word.length;
    }
    i = skipSpace(source, i);
    const value = source[i] === ":" ? i + 1 : null;
    const stop = nextComma(source, value ?? i, end);
    if (key === "path")
      return value === null ? null : writtenName(source.slice(value, stop));
    i = stop;
  }
  return null;
}
function toolContext(call, output, allowRef) {
  const hints = output.flatMap((part) => typeof part?.text === "string" ? [...part.text.matchAll(/Generated images are saved to .*? as (.+?\.png) by default/g)].map((m) => baseName(m[1])) : []);
  if (hints.length)
    return { kind: "generated", names: hints };
  if (!call)
    return { kind: "tool", names: [] };
  if (call.type === "function_call") {
    if (call.name === "view_image") {
      try {
        return { kind: "view", names: [baseName(JSON.parse(call.arguments).path)] };
      } catch {
        return { kind: "view", names: [] };
      }
    }
    return { kind: /imagegen|image_gen/.test(call.name ?? "") ? "generated" : "tool", names: [] };
  }
  const source = String(call.input ?? "");
  const views = [...source.matchAll(/(?<![\w$])view_image\s*\(/g)].map((m) => viewName(source, m.index + m[0].length));
  if (views.length || source.includes("view_image")) {
    const viewed = output.flatMap((part, i) => part?.type === "input_image" || part?.type === "output_image" ? [!fetchedIdIn(output[i - 1]?.type === "input_text" ? String(output[i - 1].text) : "", allowRef)] : []);
    if (views.length !== viewed.filter(Boolean).length)
      return { kind: "view", names: [] };
    let next = 0;
    return { kind: "view", names: viewed.map((own) => own ? views[next++] : null) };
  }
  return { kind: /image_gen|imagegen|generatedImage\(/.test(source) ? "generated" : "tool", names: [] };
}
function onlyPdf(parts2) {
  const paths = new Set(parts2.flatMap((part) => part?.type === "input_text" && typeof part.text === "string" ? [...part.text.matchAll(PDF_PATH)].map((m) => m[1].trim()) : []));
  return paths.size === 1 ? baseName([...paths][0]) : null;
}
function findImages(items, allowRef = false) {
  const calls = new Map;
  const seenFallback = new Map;
  const refs = [];
  items.forEach((item, index) => {
    if (!item || typeof item !== "object")
      return;
    if ((item.type === "function_call" || item.type === "custom_tool_call") && item.call_id)
      calls.set(item.call_id, item);
    const turnId = item.internal_chat_message_metadata_passthrough?.turn_id ?? null;
    const keyFor = (n2, contentId) => {
      if (typeof item.id === "string" && item.id)
        return `${item.id}#${n2}`;
      if (typeof item.call_id === "string" && item.call_id)
        return `${item.type}:${item.call_id}#${n2}`;
      const base = `${item.type}:${item.role ?? ""}:${turnId ?? ""}:${contentId}`;
      const seen = seenFallback.get(base) ?? 0;
      seenFallback.set(base, seen + 1);
      return `${base}#${seen}`;
    };
    if (item.type === "image_generation_call" && (knownImageDigest(item) || typeof item.result === "string" && item.result)) {
      const found = knownImageDigest(item) ?? imageDigest(item, item.result, "image/png");
      refs.push({ ...found, key: keyFor(0, found.contentId), item: index, part: null, openTag: null, closeTag: null, kind: "generated", replaceable: false, name: null, label: null, turnId, source: "generated", pdfPage: null, pdfName: null, fetchedId: null });
      return;
    }
    const field = item.type === "message" ? item.content : item.type === "function_call_output" || item.type === "custom_tool_call_output" ? item.output : null;
    if (!Array.isArray(field))
      return;
    const context = item.type === "message" ? null : toolContext(calls.get(item.call_id), field, allowRef);
    let pdfName;
    let n = 0;
    field.forEach((part, partIndex) => {
      const found = partDigest(part);
      if (!found)
        return;
      const before = field[partIndex - 1]?.type === "input_text" ? String(field[partIndex - 1].text) : null;
      const after = field[partIndex + 1]?.type === "input_text" ? String(field[partIndex + 1].text) : null;
      const open = before !== null && (OPEN_TAG.test(before) || before === "<image>");
      const close = open && after === "</image>";
      const tag = before ? OPEN_TAG.exec(before) : null;
      const kind = context?.kind ?? (item.role === "user" ? "upload" : "tool");
      const pdf = kind === "upload" ? before?.match(PDF_CAPTION) : null;
      const source = pdf ? "pdf" : kind === "upload" && before !== null && BROWSER_CAPTION.test(before) ? "browser" : kind;
      if (pdf && pdfName === undefined)
        pdfName = onlyPdf(field);
      refs.push({
        ...found,
        key: keyFor(n, found.contentId),
        item: index,
        part: partIndex,
        openTag: open ? partIndex - 1 : null,
        closeTag: close ? partIndex + 1 : null,
        kind,
        replaceable: true,
        name: tag ? baseName(tag[2]) : context?.names[n] ?? null,
        label: tag ? tag[1] : null,
        turnId,
        source,
        pdfPage: pdf?.[1] ? Number(pdf[1]) : null,
        pdfName: pdf ? pdfName ?? null : null,
        fetchedId: context && before !== null ? fetchedIdIn(before, allowRef) : null
      });
      n++;
    });
  });
  return refs;
}

// ../cam-code/plugin/src/core/jsonl.ts
import { closeSync, openSync, readSync } from "fs";
function readLines(file, start, end, visit) {
  if (start >= end)
    return start;
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(Math.min(end - start, 256 * 1024));
    let pieces = [];
    let offset = start;
    for (let position = start;position < end; ) {
      const read = readSync(fd, buffer, 0, Math.min(buffer.length, end - position), position);
      if (!read)
        break;
      const chunk = buffer.subarray(0, read);
      let from = 0;
      for (let newline = chunk.indexOf(10);newline >= 0; newline = chunk.indexOf(10, from)) {
        const last = chunk.subarray(from, newline);
        visit(pieces.length ? Buffer.concat([...pieces, last]) : last, offset);
        pieces = [];
        from = newline + 1;
        offset = position + from;
      }
      if (from < read)
        pieces.push(Buffer.from(chunk.subarray(from)));
      position += read;
    }
    return offset;
  } finally {
    closeSync(fd);
  }
}
function readRecord(file, offset, length) {
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(length);
    for (let read = 0;read < length; ) {
      const count = readSync(fd, buffer, read, length - read, offset + read);
      if (!count)
        throw new Error("incomplete transcript record");
      read += count;
    }
    return JSON.parse(buffer.toString("utf8"));
  } finally {
    closeSync(fd);
  }
}

// ../cam-code/plugin/src/core/memory.ts
var CACHE_BUDGET_BYTES = 256 * 1024 ** 2;
var CACHE_IDLE_MS = 15 * 60000;
var retained = new Set;
var retainedBytes = 0;

class LruCache {
  entries = new Map;
  limit;
  sizeOf;
  constructor(limit = 1024, sizeOf = () => 512) {
    this.limit = limit;
    this.sizeOf = sizeOf;
  }
  fresh(key) {
    const entry = this.entries.get(key);
    if (entry && performance.now() - entry.lastUsed >= CACHE_IDLE_MS) {
      this.delete(key);
      return;
    }
    return entry;
  }
  has(key) {
    return this.fresh(key) !== undefined;
  }
  get(key) {
    const entry = this.fresh(key);
    if (!entry)
      return;
    entry.lastUsed = performance.now();
    this.entries.delete(key);
    this.entries.set(key, entry);
    retained.delete(entry);
    retained.add(entry);
    return entry.value;
  }
  set(key, value) {
    this.delete(key);
    const bytes = Math.max(0, Math.ceil(this.sizeOf(value))) + key.length * 2 + 128;
    if (!Number.isFinite(bytes) || bytes > CACHE_BUDGET_BYTES || this.limit < 1)
      return;
    const entry = { value, bytes, lastUsed: performance.now(), remove: () => this.delete(key) };
    this.entries.set(key, entry);
    retained.add(entry);
    retainedBytes += bytes;
    if (this.entries.size > this.limit)
      this.delete(this.entries.keys().next().value);
    cleanupCaches();
  }
  delete(key) {
    const entry = this.entries.get(key);
    if (!entry)
      return;
    retained.delete(entry);
    retainedBytes -= entry.bytes;
    this.entries.delete(key);
  }
}
function cleanupCaches(now = performance.now()) {
  for (const entry of retained) {
    if (retainedBytes <= CACHE_BUDGET_BYTES && now - entry.lastUsed < CACHE_IDLE_MS)
      break;
    entry.remove();
  }
}
setInterval(() => cleanupCaches(), 60000).unref();

// ../cam-code/plugin/src/core/notes.ts
var ID = String.raw`IMG-\d{3,}`;
var IDS = String.raw`${ID}(?:[ \t]*[~\uFF5E\u2013\u2014-][ \t]*(?:IMG-)?\d{3,})?`;
var RECORD = new RegExp(String.raw`^ {0,3}\[\/\/\]:[ \t]*#[ \t]*\(cam[ \t]+(${IDS})[ \t]+([^()\n]+?)[ \t]*\)[ \t]*$`, "gm");
var RATING = /^(?:\u8BC4\u4EF7|rated)[ \t]*[\uFF1A:][ \t]*/i;
var CORRECTION = /^(?:\u66F4\u6B63|corrected)[ \t]*[\uFF1A:][ \t]*/i;
var MAX_RUN = 200;
function notesBy(notes, turn) {
  if (!notes || turn === null)
    return notes;
  const ratings = notes.ratings.filter((rating) => rating.turn === null || rating.turn <= turn);
  if (ratings.length === notes.ratings.length)
    return notes;
  return notes.line || ratings.length ? { ...notes, ratings } : undefined;
}
var copyNotes = (notes) => new Map([...notes].map(([id, entry]) => [id, { ...entry, ratings: [...entry.ratings] }]));
function namedIds(named) {
  const [first, last] = named.match(/\d{3,}/g).map(Number);
  if (last === undefined || last <= first || last - first >= MAX_RUN)
    return { ids: [named.match(new RegExp(ID))[0]], run: null };
  const ids = Array.from({ length: last - first + 1 }, (_, at) => `IMG-${String(first + at).padStart(3, "0")}`);
  return { ids, run: `${ids[0]}~${ids[ids.length - 1]}` };
}
function addNotes(notes, text, turn, idOf = (id) => id) {
  for (const [, named, body] of text.matchAll(RECORD)) {
    const { ids, run } = namedIds(named);
    const rating = RATING.exec(body);
    const correction = CORRECTION.exec(body);
    for (const name of ids) {
      const id = idOf(name);
      if (!id)
        continue;
      const entry = notes.get(id) ?? { line: null, ratings: [] };
      if (rating) {
        const said = body.slice(rating[0].length).trim();
        if (said)
          entry.ratings.push({ turn, text: said });
      } else if (correction) {
        const line = body.slice(correction[0].length).trim();
        if (line) {
          entry.line = line;
          if (run)
            entry.run = run;
          else
            delete entry.run;
        }
      } else if (entry.line === null) {
        entry.line = body.trim();
        if (run)
          entry.run = run;
      }
      notes.set(id, entry);
    }
  }
}

// ../cam-code/plugin/src/core/pixels.ts
import { mkdirSync as mkdirSync3, readFileSync as readFileSync4, writeFileSync as writeFileSync3 } from "fs";
import { join as join6 } from "path";

// ../cam-code/plugin/src/core/disk-cache.ts
import { lstatSync, realpathSync, unlinkSync, utimesSync } from "fs";
var PIXEL_CACHE_BUDGET_BYTES = 64 * 1024 ** 2;
var CONTENT_DIGEST = /^[0-9a-f]{64}$/;
var ORPHAN_GRACE_MS = 60 * 60000;
function cachedFile(path, maxSize, touch = false) {
  try {
    const file = lstatSync(path);
    if (!file.isFile() || file.size === 0 || file.size > maxSize)
      return false;
    const now = Date.now();
    if (touch && now - file.mtimeMs >= 60000) {
      try {
        utimesSync(path, new Date(now), new Date(now));
      } catch {}
    }
    return true;
  } catch {
    return false;
  }
}

// ../cam-code/plugin/src/core/png.ts
import { createHash as createHash2 } from "crypto";
import { inflateSync } from "zlib";
var PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
function paeth(left, above, upperLeft) {
  const predicted = left + above - upperLeft;
  const leftDistance = Math.abs(predicted - left);
  const aboveDistance = Math.abs(predicted - above);
  const upperLeftDistance = Math.abs(predicted - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance)
    return left;
  if (aboveDistance <= upperLeftDistance)
    return above;
  return upperLeft;
}
function decodePng(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("invalid PNG signature");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const imageData = [];
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length)
      throw new Error("truncated PNG chunk");
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      if (length !== 13)
        throw new Error("invalid PNG header");
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 2 && data[9] !== 6 || data[12] !== 0) {
        throw new Error(`unsupported PNG encoding: depth=${data[8]}, color=${data[9]}, interlace=${data[12]}`);
      }
      channels = data[9] === 2 ? 3 : 4;
    } else if (type === "IDAT") {
      imageData.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = end;
  }
  if (!width || !height || !channels || !imageData.length || width * height > 1e8) {
    throw new Error("invalid or oversized PNG image");
  }
  const rowBytes = width * channels;
  const expectedBytes = height * (rowBytes + 1);
  const inflated = inflateSync(Buffer.concat(imageData), { maxOutputLength: expectedBytes });
  if (inflated.length !== expectedBytes)
    throw new Error("invalid PNG scanline size");
  const pixels = Buffer.allocUnsafe(width * height * 4);
  let previous = Buffer.alloc(rowBytes);
  for (let y = 0;y < height; y++) {
    const rowStart = y * (rowBytes + 1);
    const filter = inflated[rowStart];
    const row = Buffer.allocUnsafe(rowBytes);
    for (let i = 0;i < rowBytes; i++) {
      const left = i >= channels ? row[i - channels] : 0;
      const above = previous[i];
      const upperLeft = i >= channels ? previous[i - channels] : 0;
      let predictor;
      switch (filter) {
        case 0:
          predictor = 0;
          break;
        case 1:
          predictor = left;
          break;
        case 2:
          predictor = above;
          break;
        case 3:
          predictor = Math.floor((left + above) / 2);
          break;
        case 4:
          predictor = paeth(left, above, upperLeft);
          break;
        default:
          throw new Error(`unsupported PNG filter: ${filter}`);
      }
      row[i] = inflated[rowStart + 1 + i] + predictor & 255;
    }
    for (let x = 0;x < width; x++) {
      const source = x * channels;
      const target = (y * width + x) * 4;
      pixels[target] = row[source];
      pixels[target + 1] = row[source + 1];
      pixels[target + 2] = row[source + 2];
      pixels[target + 3] = channels === 4 ? row[source + 3] : 255;
    }
    previous = row;
  }
  const dimensions = Buffer.alloc(8);
  dimensions.writeUInt32BE(width, 0);
  dimensions.writeUInt32BE(height, 4);
  return {
    width,
    height,
    pixels,
    pixelSha256: createHash2("sha256").update(dimensions).update(pixels).digest("hex")
  };
}

// ../cam-code/plugin/src/core/pixels.ts
var pixelHashes = new LruCache(1e4);
var pixelCacheDir = null;
function storedPixelHash(contentId) {
  if (!pixelCacheDir || !CONTENT_DIGEST.test(contentId))
    return;
  try {
    const file = join6(pixelCacheDir, contentId.slice(0, 2), contentId);
    if (!cachedFile(file, 128, true))
      return;
    const text = readFileSync4(file, "utf8").trim();
    return text === "-" ? null : CONTENT_DIGEST.test(text) ? text : undefined;
  } catch {
    return;
  }
}
function storePixelHash(contentId, hash) {
  if (!pixelCacheDir || !CONTENT_DIGEST.test(contentId))
    return;
  try {
    const folder = join6(pixelCacheDir, contentId.slice(0, 2));
    mkdirSync3(folder, { recursive: true });
    writeFileSync3(join6(folder, contentId), hash ?? "-", { flag: "wx" });
  } catch {}
}
function pixelHashOfData(ref, value) {
  if (ref.mime !== "image/png")
    return null;
  if (!pixelHashes.has(ref.contentId)) {
    let hash = storedPixelHash(ref.contentId);
    if (hash === undefined) {
      try {
        hash = decodePng(Buffer.from(value, "base64")).pixelSha256;
      } catch {
        hash = null;
      }
      storePixelHash(ref.contentId, hash);
    }
    pixelHashes.set(ref.contentId, hash);
  }
  return pixelHashes.get(ref.contentId) ?? null;
}

// ../cam-code/plugin/src/adapters/codex/thread-index.ts
var SEGMENT_NAME = /^rollout-[0-9T:-]+-([0-9a-f-]{36})(?:_([0-9a-f-]{36}))?\.jsonl(?:\.zst)?$/;
var files = new LruCache(128, (cache3) => cache3.weight);
function walk(directory) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const full = join7(directory, entry.name);
    return entry.isDirectory() ? walk(full) : entry.isFile() ? [full] : [];
  });
}
var indexedPixels = new WeakMap;
function parseRecord(line, offset, file, cache3) {
  let record;
  try {
    record = JSON.parse(line.toString("utf8"));
  } catch {
    return;
  }
  if (!record || typeof record !== "object")
    return;
  let retained2 = line.length;
  if (line.length >= 4096 && record.payload && typeof record.payload === "object") {
    let visit = function(value, path) {
      for (const [key, child] of Object.entries(value)) {
        if (child && typeof child === "object") {
          visit(child, [...path, key]);
          continue;
        }
        if (typeof child !== "string" || child.length < 4096)
          continue;
        const inline = key === "image_url" && (value.type === "input_image" || value.type === "output_image") ? /^data:([^;,]+);base64,/.exec(child) : null;
        const generated = key === "result" && value.type === "image_generation_call";
        if (!inline && !generated && !(record.type === "event_msg" && path.includes("images")))
          continue;
        const data = inline ? child.slice(inline[0].length) : child;
        const digest = inline || generated ? imageDigest(value, data, inline?.[1] ?? "image/png") : undefined;
        deferred.push({ path: [...path, key], digest, pixels: digest ? pixelHashOfData(digest, data) : null });
        retained2 -= child.length;
        value[key] = "";
      }
    };
    const length = line.length;
    const deferred = [];
    visit(record.payload, []);
    if (deferred.length) {
      record = JSON.parse(JSON.stringify(record));
      for (const { path, digest, pixels } of deferred) {
        let owner = record.payload;
        for (const step of path.slice(0, -1))
          owner = owner[step];
        if (digest) {
          rememberImageDigest(owner, digest);
          indexedPixels.set(owner, pixels ?? null);
        }
        Object.defineProperty(owner, path.at(-1), { enumerable: true, get: loadField(file, offset, length, path, digest?.contentId) });
      }
    }
  }
  cache3.weight += Math.max(128, retained2) * 4;
  cache3.records.push({ offset, type: record.type, payload: record.payload ?? {}, timestamp: record.timestamp ?? null });
}
var lastArchive;
function archiveData(file) {
  const { size, mtimeMs } = statSync3(file);
  if (lastArchive?.file === file && lastArchive.size === size && lastArchive.mtimeMs === mtimeMs) {
    const data2 = lastArchive.data.deref();
    if (data2)
      return data2;
  }
  const data = zstdDecompressSync(readFileSync5(file));
  lastArchive = { file, size, mtimeMs, data: new WeakRef(data) };
  return data;
}
function loadField(file, offset, length, path, contentId) {
  return () => {
    const plain = file.replace(/\.zst$/, "");
    const current = existing(plain);
    if (!current)
      throw missing(plain);
    let value = current.endsWith(".zst") ? JSON.parse(archiveData(current).toString("utf8", offset, offset + length)).payload : readRecord(current, offset, length).payload;
    for (const step of path)
      value = value[step];
    if (contentId) {
      const data = path.at(-1) === "image_url" ? value.slice(value.indexOf(",") + 1) : value;
      if (createHash3("sha256").update(data).digest("hex") !== contentId)
        throw new Error("rollout image changed");
    }
    return value;
  };
}
var missing = (plain) => Object.assign(new Error(`rollout missing: ${basename(plain)}`), { code: "ENOENT" });
function existing(plain) {
  return existsSync2(plain) ? plain : existsSync2(`${plain}.zst`) ? `${plain}.zst` : null;
}
function records(plain) {
  const file = existing(plain);
  if (!file)
    throw missing(plain);
  const stat = statSync3(file);
  let cache3 = files.get(file);
  if (file.endsWith(".zst")) {
    if (!cache3 || cache3.size !== stat.size || cache3.mtimeMs !== stat.mtimeMs) {
      cache3 = { size: stat.size, mtimeMs: stat.mtimeMs, parsedTo: 0, weight: 0, records: [] };
      const data = archiveData(file);
      let offset = 0;
      for (let end = data.indexOf(10);end >= 0; end = data.indexOf(10, offset)) {
        parseRecord(data.subarray(offset, end), offset, file, cache3);
        offset = end + 1;
      }
      cache3.parsedTo = offset;
      files.set(file, cache3);
    }
    return cache3.records;
  }
  if (!cache3 || stat.size < cache3.size || stat.size === cache3.size && stat.mtimeMs !== cache3.mtimeMs)
    cache3 = { size: 0, mtimeMs: 0, parsedTo: 0, weight: 0, records: [] };
  if (stat.size !== cache3.size || stat.mtimeMs !== cache3.mtimeMs) {
    const target = cache3;
    cache3.parsedTo = readLines(file, cache3.parsedTo, stat.size, (line, offset) => parseRecord(line, offset, file, target));
    cache3.size = stat.size;
    cache3.mtimeMs = stat.mtimeMs;
    files.set(file, cache3);
  }
  return cache3.records;
}
var FULL_WALK_MS = 60000;
var MISSED_WALK_MS = 5000;
var trees = new LruCache(4, (tree) => tree.segments.size * 1024);
var archivedOf = (sessionsDir) => join7(dirname2(sessionsDir), "archived_sessions");
function recentFolders(sessionsDir, now = Date.now()) {
  const pad = (n) => String(n).padStart(2, "0");
  const folders = new Set;
  for (const at of [now, now - 86400000]) {
    const day = new Date(at);
    folders.add(join7(sessionsDir, String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate())));
    folders.add(join7(sessionsDir, String(day.getUTCFullYear()), pad(day.getUTCMonth() + 1), pad(day.getUTCDate())));
  }
  return [...folders];
}
function addSegment(tree, file) {
  const match = SEGMENT_NAME.exec(basename(file));
  if (!match)
    return;
  tree.segments.set(match[2] ?? match[1], file.replace(/\.zst$/, ""));
  tree.threadOf.set(match[2] ?? match[1], match[1]);
}
function allSegments(sessionsDir, missed = false) {
  const now = Date.now();
  let tree = trees.get(sessionsDir);
  const again = missed && (!tree || now - tree.missedAt >= MISSED_WALK_MS);
  if (!tree || again || now - tree.walkedAt > FULL_WALK_MS) {
    tree = { walkedAt: now, missedAt: again ? now : tree?.missedAt ?? 0, segments: new Map, threadOf: new Map };
    for (const file of [...walk(archivedOf(sessionsDir)), ...walk(sessionsDir)])
      addSegment(tree, file);
    trees.set(sessionsDir, tree);
    return tree;
  }
  const previousSize = tree.segments.size;
  for (const folder of recentFolders(sessionsDir, now)) {
    let names;
    try {
      names = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of names)
      addSegment(tree, join7(folder, name));
  }
  if (tree.segments.size !== previousSize)
    trees.set(sessionsDir, tree);
  return tree;
}
function withSegments(sessionsDir, read) {
  try {
    return read(allSegments(sessionsDir));
  } catch (error) {
    if (error?.code !== "ENOENT")
      throw error;
    return read(allSegments(sessionsDir, true));
  }
}
var baseOf = (first) => first?.type === "session_meta" ? first.payload.history_base ?? null : null;
function effective(segments, segmentId, endOffset = Number.POSITIVE_INFINITY, missing2 = null) {
  const file = segments.get(segmentId);
  if (!file)
    throw Object.assign(new Error(`rollout segment not found: ${segmentId}`), { code: "ENOENT" });
  const parsed = records(file);
  const base = baseOf(parsed[0]);
  let inherited = [];
  if (base) {
    try {
      inherited = effective(segments, base.thread_id, base.end_byte_offset, missing2);
    } catch (error) {
      if (!missing2 || error?.code !== "ENOENT")
        throw error;
      if (!missing2.includes(base.thread_id))
        missing2.push(base.thread_id);
    }
  }
  return [...inherited, ...parsed.filter((record) => record.offset < endOffset)];
}
function imageData(items, ref) {
  try {
    const item = items[ref.item];
    if (ref.part === null) {
      const data = item?.result;
      return typeof data === "string" ? data : null;
    }
    const url = (item?.content ?? item?.output)?.[ref.part]?.image_url;
    return typeof url === "string" ? url.slice(url.indexOf(",") + 1) : null;
  } catch {
    return null;
  }
}
function pixelHashOf(items, ref) {
  const item = items[ref.item];
  const owner = ref.part === null ? item : (item?.content ?? item?.output)?.[ref.part];
  if (owner && indexedPixels.has(owner))
    return indexedPixels.get(owner);
  const value = imageData(items, ref);
  return value === null ? null : pixelHashOfData(ref, value);
}
function buildIndex(threadId, history) {
  const turnNumbers = new Map;
  const items = [];
  const activeTurn = [];
  const notes = new Map;
  let current = null;
  let compaction = null;
  const interrupted = new Set;
  for (const record of history) {
    if (record.type === "compacted" && Array.isArray(record.payload.replacement_history)) {
      compaction = { before: items.length, kept: new Set(findImages(record.payload.replacement_history).map((ref) => ref.key)), notes: copyNotes(notes) };
    }
    if (record.type === "event_msg" && record.payload.type === "task_started" && record.payload.turn_id) {
      current = record.payload.turn_id;
      if (!turnNumbers.has(current))
        turnNumbers.set(current, turnNumbers.size + 1);
    }
    if (record.type === "event_msg" && record.payload.type === "turn_aborted" && current)
      interrupted.add(turnNumbers.get(current));
    if (record.type !== "response_item")
      continue;
    items.push(record.payload);
    activeTurn.push(current);
    const { type, role, content } = record.payload;
    if (type === "message" && role === "assistant" && Array.isArray(content)) {
      const turn = current ? turnNumbers.get(current) ?? null : null;
      for (const part of content)
        if (part?.type === "output_text" && typeof part.text === "string")
          addNotes(notes, part.text, turn);
    }
  }
  const images = [];
  const byKey = new Map;
  const copies = new Map;
  for (const ref of findImages(items)) {
    if (byKey.has(ref.key) || copies.has(ref.key))
      continue;
    const turnId = ref.turnId ?? activeTurn[ref.item];
    const turn = turnId ? turnNumbers.get(turnId) ?? null : null;
    const pixelSha256 = pixelHashOf(items, ref);
    const original = ref.fetchedId ? images.find((image) => image.id === ref.fetchedId) : undefined;
    if (original && (original.contentId === ref.contentId || pixelSha256 !== null && original.pixelSha256 === pixelSha256)) {
      copies.set(ref.key, { key: ref.key, of: original.id, turn });
      continue;
    }
    const entry = { ...ref, id: `IMG-${String(images.length + 1).padStart(3, "0")}`, turn, bytes: Math.floor(ref.base64Chars * 3 / 4), pixelSha256 };
    images.push(entry);
    byKey.set(ref.key, entry);
  }
  for (const entry of images) {
    if (entry.name)
      continue;
    const twin = images.find((other) => other.name && (other.contentId === entry.contentId || entry.pixelSha256 !== null && other.pixelSha256 === entry.pixelSha256));
    if (twin)
      entry.name = twin.name;
  }
  if (compaction) {
    for (const entry of images)
      if (entry.item < compaction.before && !compaction.kept.has(entry.key))
        entry.compacted = true;
  }
  return { threadId, images, byKey, turns: turnNumbers.size, turnNumbers, copies, notes, items, interrupted, ...compaction ? { compaction: { before: compaction.before, notes: compaction.notes } } : {} };
}
function firstLine(file) {
  const fd = openSync2(file, "r");
  try {
    const chunks = [];
    const chunk = Buffer.alloc(64 * 1024);
    for (let position = 0;; position += chunk.length) {
      const read = readSync2(fd, chunk, 0, chunk.length, position);
      if (read <= 0)
        break;
      const end = chunk.subarray(0, read).indexOf(10);
      chunks.push(Buffer.from(chunk.subarray(0, end >= 0 ? end : read)));
      if (end >= 0 || read < chunk.length)
        break;
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally {
    closeSync2(fd);
  }
}
function firstRecord(plain) {
  if (!existsSync2(plain))
    return records(plain)[0] ?? null;
  try {
    const raw = JSON.parse(firstLine(plain));
    return { offset: 0, type: raw.type, payload: raw.payload ?? {}, timestamp: typeof raw.timestamp === "string" ? raw.timestamp : null };
  } catch {
    return null;
  }
}
var origins = new LruCache;
function forkOrigin(sessionsDir, threadId) {
  if (origins.has(threadId))
    return origins.get(threadId);
  const meta = withSegments(sessionsDir, ({ segments }) => {
    const first = segments.get(threadId);
    return first ? { found: true, record: firstRecord(first) } : { found: false, record: null };
  });
  if (!meta.found || !meta.record)
    return null;
  const origin = meta.record.type === "session_meta" && meta.record.payload.forked_from_id ? { parent: meta.record.payload.forked_from_id, at: meta.record.payload.timestamp ?? "" } : null;
  origins.set(threadId, origin);
  return origin;
}
var spawners = new LruCache;
function spawnParent(sessionsDir, threadId) {
  const key = `${sessionsDir}\x00${threadId}`;
  if (spawners.has(key))
    return spawners.get(key);
  const meta = withSegments(sessionsDir, ({ segments }) => {
    const first = segments.get(threadId);
    return first ? { found: true, record: firstRecord(first) } : { found: false, record: null };
  });
  if (!meta.found || !meta.record)
    return null;
  const payload = meta.record.type === "session_meta" ? meta.record.payload : null;
  const spawn = payload?.source?.subagent?.thread_spawn;
  const parent = payload && !payload.forked_from_id && spawn ? spawn.parent_thread_id ?? payload.parent_thread_id : null;
  spawners.set(key, typeof parent === "string" ? parent : null);
  return spawners.get(key);
}
var starts = new LruCache;
function threadStartedAt(sessionsDir, threadId, depth = 0) {
  const origin = forkOrigin(sessionsDir, threadId);
  if (origin && depth < 16)
    return threadStartedAt(sessionsDir, origin.parent, depth + 1) ?? (origin.at || null);
  const key = `${sessionsDir}\x00${threadId}`;
  if (starts.has(key))
    return starts.get(key);
  const meta = withSegments(sessionsDir, ({ segments }) => {
    const first = segments.get(threadId);
    return first ? { found: true, record: firstRecord(first) } : { found: false, record: null };
  });
  if (!meta.found || !meta.record)
    return null;
  const at = (meta.record.type === "session_meta" ? meta.record.payload.timestamp : null) ?? meta.record.timestamp ?? null;
  starts.set(key, typeof at === "string" ? at : null);
  return starts.get(key);
}
function hasRollout(sessionsDir, threadId) {
  return allSegments(sessionsDir).segments.has(threadId);
}
function sideChatOrigin(threadId, forkedFrom, sessionsDir) {
  return forkedFrom && forkedFrom !== threadId && !hasRollout(sessionsDir, threadId) ? forkedFrom : null;
}
function sessionMetaOf(sessionsDir, threadId) {
  return withSegments(sessionsDir, ({ segments }) => {
    const first = segments.get(threadId);
    const record = first ? firstRecord(first) : null;
    return record?.type === "session_meta" ? record.payload : null;
  });
}
var noteTakers = new LruCache;
function writesNotes(sessionsDir, threadId) {
  const key = `${sessionsDir}\x00${threadId}`;
  if (noteTakers.has(key))
    return noteTakers.get(key);
  const meta = sessionMetaOf(sessionsDir, threadId);
  if (!meta)
    return true;
  const source = meta.source;
  const own = !(source && typeof source === "object" && (("subagent" in source) || ("internal" in source)));
  noteTakers.set(key, own);
  return own;
}
function registeredHead(sessionsDir, threadId, heads, segments) {
  try {
    const home = dirname2(sessionsDir);
    const config = join7(home, "config.toml");
    const dir = sqliteHome(home, existsSync2(config) ? readFileSync5(config, "utf8") : "");
    const sqlite = process.getBuiltinModule("node:sqlite");
    if (!sqlite)
      return;
    const db = new sqlite.DatabaseSync(join7(dir, "state_5.sqlite"), { readOnly: true });
    try {
      const path = db.prepare("SELECT rollout_path FROM threads WHERE id = ?").get(threadId)?.rollout_path;
      if (typeof path !== "string")
        return;
      const active = toNamespacedPath(path.replace(/\.zst$/, ""));
      return heads.find((id) => relative(active, toNamespacedPath(segments.get(id))) === "");
    } finally {
      db.close();
    }
  } catch {
    return;
  }
}
function readThreadHistory(sessionsDir, threadId, missing2 = []) {
  const read = ({ segments, threadOf }, gaps) => {
    const own = [...segments.keys()].filter((id) => threadOf.get(id) === threadId);
    if (!own.length)
      throw new Error(`no rollout found for thread ${threadId}`);
    const bases = new Set(own.length > 1 ? own.map((id) => baseOf(firstRecord(segments.get(id)) ?? undefined)?.thread_id).filter(Boolean) : []);
    const heads = own.filter((id) => !bases.has(id));
    const head = heads.length > 1 ? registeredHead(sessionsDir, threadId, heads, segments) : heads[0];
    if (!head)
      throw new Error(`expected one latest rollout segment for ${threadId}, found ${heads.length}`);
    return effective(segments, head, Number.POSITIVE_INFINITY, gaps);
  };
  try {
    return read(allSegments(sessionsDir), null);
  } catch (error) {
    if (error?.code !== "ENOENT")
      throw error;
    return read(allSegments(sessionsDir, true), missing2);
  }
}
function loadThreadIndex(sessionsDir, threadId) {
  return buildIndex(threadId, readThreadHistory(sessionsDir, threadId));
}

// ../cam-code/plugin/src/adapters/codex/selection.ts
function effectiveSelection(threadId, sessionsDir, dir = selectionDir, depth = 0) {
  const own = ownSelection(threadId, sessionsDir, dir, depth);
  const subagent = typeof own.auto === "boolean" || depth > 16 ? false : mainTaskOf(sessionsDir, threadId) !== null;
  if (subagent)
    return childSelection(own, threadStartedAt(sessionsDir, threadId));
  return withAutoDefault(own, threadStartedAt(sessionsDir, threadId), autoDefaultSince(dir));
}
function mainTaskOf(sessionsDir, threadId, depth = 0) {
  const parent = spawnParent(sessionsDir, threadId);
  if (!parent)
    return null;
  return (depth < 16 ? mainTaskOf(sessionsDir, parent, depth + 1) : null) ?? parent;
}
function childSelection(own, startedAt) {
  return { ...own, auto: true, autoSince: own.autoSince ?? startedAt ?? new Date().toISOString() };
}
function sideChatSelection(origin, sessionsDir, dir = selectionDir) {
  const from = effectiveSelection(origin, sessionsDir, dir);
  return { threadId: origin, unchecked: {}, auto: true, autoSince: from.autoSince ?? new Date().toISOString(), ...from.pinned ? { pinned: from.pinned } : {} };
}
function ownSelection(threadId, sessionsDir, dir, depth) {
  if (existsSync3(fileFor(threadId, dir)) || depth > 16)
    return readSelection(threadId, dir);
  const origin = forkOrigin(sessionsDir, threadId);
  if (!origin)
    return { threadId, unchecked: {} };
  const parent = effectiveSelection(origin.parent, sessionsDir, dir, depth + 1);
  const before = (entries = {}) => Object.fromEntries(Object.entries(entries).filter(([, entry]) => !origin.at || entry.at <= origin.at));
  const unchecked = before(parent.unchecked);
  const pinned = before(parent.pinned);
  const used = !!parent.autoSince && (!origin.at || parent.autoSince <= origin.at);
  const auto = used && parent.auto === true && (!origin.at || !parent.autoAt || parent.autoAt <= origin.at);
  if (!Object.keys(unchecked).length && !Object.keys(pinned).length && !used)
    return { threadId, unchecked: {} };
  const switches = used ? { auto, autoSince: parent.autoSince, ...auto ? { autoAt: parent.autoAt } : {} } : {};
  const inherited = { threadId, unchecked, ...switches, ...Object.keys(pinned).length ? { pinned } : {}, inheritedFrom: origin.parent };
  writeSelection(inherited, dir);
  return inherited;
}

// ../cam-code/plugin/src/core/words.ts
var WORDS = {
  zh: {
    kind: { upload: "\u7528\u6237\u4E0A\u4F20", view: "\u5DE5\u5177\u67E5\u770B\u7684\u56FE\u7247", generated: "\u751F\u6210\u7684\u56FE\u7247", tool: "\u5DE5\u5177\u7ED3\u679C\u91CC\u7684\u56FE\u7247" },
    kindShort: { upload: "\u4E0A\u4F20", view: "\u67E5\u770B", generated: "\u751F\u6210", tool: "\u5DE5\u5177" },
    sameShort: (id) => `\u540C ${id}`,
    unnamed: "\u672A\u547D\u540D",
    turn: (n) => `\u7B2C ${n} \u8F6E`,
    thisTurn: "\u672C\u8F6E",
    newImage: "\uFF08\u65B0\u56FE\u7247\uFF09",
    omitted: "\u5DF2\u7701\u7565",
    notRepeated: "\u672A\u91CD\u590D\u63D0\u4F9B",
    included: "\u5DF2\u63D0\u4F9B",
    includedAwaiting: "\u5DF2\u63D0\u4F9B\uFF0C\u8FD8\u6CA1\u6709\u7279\u5F81\u884C",
    awaitingNote: (ids) => `\u7279\u5F81\u884C\u8BF4\u660E\uFF1A${ids.join("\u3001")} \u5728\u5B83\u4EEC\u90A3\u4E00\u8F6E\u6CA1\u6709\u5199\u4E0A\u7279\u5F81\u884C\uFF0C\u539F\u56FE\u8FD9\u4E00\u8F6E\u518D\u63D0\u4F9B\u4E00\u6B21\uFF08\u524D\u9762\u6807\u7740\u201C\u5DF2\u63D0\u4F9B\uFF0C\u8FD8\u6CA1\u6709\u7279\u5F81\u884C\u201D\uFF09\u3002\u8BF7\u5728\u8FD9\u4E00\u8F6E\u6700\u540E\u90A3\u6761\u56DE\u590D\u7684\u5F00\u5934\uFF0C\u4E5F\u7ED9\u5B83\u4EEC\u5404\u5199\u4E00\u884C\u3002`,
    separator: "\uFF0C",
    heading: (id, label, state, fields) => `[\u56FE\u7247 ${id}${label ? `\uFF08${label}\uFF09` : ""} ${state}\uFF5C${fields.join("\uFF5C")}]`,
    plain: (id) => `\u9700\u8981\u91CD\u770B\u65F6\uFF0C\u5728\u56DE\u590D\u91CC\u5199\u201C\u9700\u8981 ${id}\u201D\u3002`,
    duplicate: (id, where) => `\u8FD9\u5F20\u56FE\u548C ${id}\uFF08${where}\uFF09\u5185\u5BB9\u5B8C\u5168\u76F8\u540C\uFF0C\u90A3\u4E00\u6761\u5728\u672C\u6B21\u8BF7\u6C42\u91CC\u7167\u5E38\u63D0\u4F9B\uFF0C\u8BF7\u76F4\u63A5\u53C2\u8003\u90A3\u4E00\u6761\u3002`,
    note: [
      "\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A\u4E3A\u4E86\u8282\u7701\u4E0A\u4E0B\u6587\uFF0C\u7528\u6237\u53D6\u6D88\u52FE\u9009\u4E86\u8FD9\u4E2A\u4EFB\u52A1\u91CC\u7684\u90E8\u5206\u56FE\u7247\u3002\u540E\u9762\u7684\u5BF9\u8BDD\u91CC\uFF0C\u8FD9\u4E9B\u56FE\u7247\u539F\u6765\u7684\u4F4D\u7F6E\u88AB\u6362\u6210\u4E86\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u7701\u7565\u2026]\u201D\u8FD9\u6837\u7684\u5360\u4F4D\u6587\u5B57\uFF1B\u4ECD\u5728\u63D0\u4F9B\u7684\u56FE\u7247\u524D\u9762\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\uFF0C\u7D27\u63A5\u7740\u5C31\u662F\u539F\u56FE\u3002",
      "\u8FD9\u4E9B\u56FE\u7247\u5728\u5B83\u4EEC\u51FA\u73B0\u7684\u90A3\u4E00\u8F6E\u771F\u5B9E\u5B58\u5728\uFF0C\u4F60\u5F53\u65F6\u6536\u5230\u5E76\u770B\u8FC7\uFF1B\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\uFF0C\u4EE5\u53CA\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\uFF0C\u90FD\u662F\u770B\u7740\u539F\u56FE\u505A\u51FA\u7684\uFF0C\u4ECD\u7136\u6709\u6548\u3002\u4E0D\u8981\u56E0\u4E3A\u73B0\u5728\u770B\u4E0D\u5230\uFF0C\u5C31\u8BA4\u4E3A\u4E4B\u524D\u7684\u56DE\u7B54\u662F\u731C\u6D4B\u6216\u9519\u8BEF\uFF0C\u4E5F\u4E0D\u8981\u6536\u56DE\u6216\u9053\u6B49\u3002",
      "\u88AB\u95EE\u5230\u73B0\u5728\u80FD\u4E0D\u80FD\u770B\u5230\u67D0\u5F20\u88AB\u7701\u7565\u7684\u56FE\u7247\u65F6\uFF0C\u5982\u5B9E\u8BF4\u660E\u73B0\u5728\u770B\u4E0D\u5230\uFF08\u88AB\u7528\u6237\u7701\u7565\u4E86\uFF09\uFF0C\u5E76\u8BF4\u660E\u4E4B\u524D\u7684\u63CF\u8FF0\u4ECD\u7136\u6709\u6548\u3002\u73B0\u5728\u770B\u4E0D\u5230\u753B\u9762\uFF0C\u5C31\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002\u9700\u8981\u91CD\u65B0\u770B\u67D0\u5F20\u56FE\u65F6\uFF0C\u5728\u56DE\u590D\u91CC\u539F\u6837\u5199\u51FA\u201C\u9700\u8981 IMG-xxx\u201D\uFF08\u51E0\u5F20\u5C31\u5199\u201C\u9700\u8981 IMG-002\u3001IMG-003\u201D\uFF09\uFF1A\u5DE5\u5177\u9760\u8FD9\u51E0\u4E2A\u5B57\u8BA4\u51FA\u4F60\u8981\u7684\u56FE\u3002\u7528\u6237\u91CD\u65B0\u52FE\u9009\u540E\uFF0C\u539F\u56FE\u4F1A\u56DE\u5230\u5B83\u5728\u5BF9\u8BDD\u91CC\u539F\u6765\u7684\u4F4D\u7F6E\uFF1A\u90A3\u91CC\u7684\u5360\u4F4D\u6587\u5B57\u6362\u6210\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\u548C\u539F\u56FE\uFF1B\u5B83\u4E0D\u4F1A\u51FA\u73B0\u5728\u7528\u6237\u7684\u65B0\u6D88\u606F\u91CC\uFF0C\u6240\u4EE5\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\u6216\u9644\u4E0A\u56FE\u7247\u3002\u4E0D\u8981\u81EA\u5DF1\u7528\u5DE5\u5177\u53BB\u8BFB\u53D6\u8FD9\u4E9B\u56FE\u7247\u3002",
      "\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\u7684\u56FE\u7247\u73B0\u5728\u5C31\u5728\u4F60\u9762\u524D\uFF0C\u5373\u4F7F\u5B83\u4E4B\u524D\u88AB\u7701\u7565\u8FC7\u3001\u6216\u8005\u6B63\u662F\u4F60\u8981\u8FC7\u7684\u56FE\uFF1A\u88AB\u95EE\u5230\u5B83\u65F6\uFF0C\u76F4\u63A5\u770B\u56FE\u56DE\u7B54\uFF0C\u4E0D\u8981\u8BF4\u770B\u4E0D\u5230\u3002"
    ].join(`
`),
    autoPlain: (id) => `\u9700\u8981\u539F\u56FE\u65F6\u8C03\u7528 cam_view_image\uFF0C\u4F20\u5165\u201C${id}\u201D\u3002`,
    autoNote: [
      "\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A\u8FD9\u4E2A\u4EFB\u52A1\u5F00\u7740\u201C\u81EA\u52A8\u9009\u56FE\u201D\u3002\u4E3A\u4E86\u8282\u7701\u4E0A\u4E0B\u6587\uFF0C\u4E4B\u524D\u5404\u8F6E\u7684\u56FE\u7247\u9ED8\u8BA4\u4E0D\u518D\u968F\u8BF7\u6C42\u63D0\u4F9B\uFF0C\u540E\u9762\u7684\u5BF9\u8BDD\u91CC\uFF0C\u5B83\u4EEC\u539F\u6765\u7684\u4F4D\u7F6E\u6362\u6210\u4E86\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u7701\u7565\u2026]\u201D\u8FD9\u6837\u7684\u5360\u4F4D\u6587\u5B57\uFF1B\u672C\u8F6E\u65B0\u51FA\u73B0\u7684\u56FE\u7247\u7167\u5E38\u63D0\u4F9B\uFF0C\u7528\u6237\u56FA\u5B9A\u53D1\u9001\u7684\u56FE\u7247\u4E5F\u7167\u5E38\u63D0\u4F9B\uFF0C\u524D\u9762\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\uFF0C\u7D27\u63A5\u7740\u5C31\u662F\u539F\u56FE\u3002",
      "\u8FD9\u4E9B\u56FE\u7247\u5728\u5B83\u4EEC\u51FA\u73B0\u7684\u90A3\u4E00\u8F6E\u771F\u5B9E\u5B58\u5728\uFF0C\u4F60\u5F53\u65F6\u6536\u5230\u5E76\u770B\u8FC7\uFF1B\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\uFF0C\u4EE5\u53CA\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\uFF0C\u90FD\u662F\u770B\u7740\u539F\u56FE\u505A\u51FA\u7684\uFF0C\u4ECD\u7136\u6709\u6548\u3002\u4E0D\u8981\u56E0\u4E3A\u73B0\u5728\u770B\u4E0D\u5230\uFF0C\u5C31\u8BA4\u4E3A\u4E4B\u524D\u7684\u56DE\u7B54\u662F\u731C\u6D4B\u6216\u9519\u8BEF\uFF0C\u4E5F\u4E0D\u8981\u6536\u56DE\u6216\u9053\u6B49\u3002",
      "\u56DE\u7B54\u9700\u8981\u770B\u67D0\u5F20\u88AB\u7701\u7565\u7684\u56FE\u7247\u3001\u800C\u4F60\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\uFF0C\u8C03\u7528 cam_view_image \u5DE5\u5177\uFF0C\u4F20\u5165\u5B83\u7684\u7F16\u53F7\uFF08\u51E0\u5F20\u5C31\u4E00\u6B21\u4F20\u51E0\u4E2A\uFF09\uFF0C\u539F\u56FE\u4F1A\u51FA\u73B0\u5728\u8FD9\u6B21\u7684\u5DE5\u5177\u7ED3\u679C\u91CC\uFF0C\u524D\u9762\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u53D6\u56DE\u7684\u539F\u56FE\u2026]\u201D\uFF0C\u62FF\u5230\u540E\u770B\u56FE\u56DE\u7B54\u3002\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u591F\u7528\u65F6\uFF0C\u4E0D\u8981\u8C03\u7528\u3002\u73B0\u5728\u770B\u4E0D\u5230\u7684\u753B\u9762\u7EC6\u8282\uFF0C\u4E0D\u8981\u731C\u6D4B\u6216\u8865\u5145\uFF1B\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\u56FE\u7247\uFF0C\u4E5F\u4E0D\u8981\u7528\u5176\u4ED6\u5DE5\u5177\u53BB\u8BFB\u53D6\u8FD9\u4E9B\u88AB\u7701\u7565\u7684\u56FE\u7247\u7684\u6587\u4EF6\uFF1B\u7528\u6237\u65B0\u8BA9\u4F60\u770B\u7684\u56FE\u7247\u4E0D\u53D7\u5F71\u54CD\uFF0C\u7167\u5E38\u53BB\u770B\u3002",
      "\u7528 cam_view_image \u53D6\u56DE\u7684\u56FE\u7247\u53EA\u5728\u672C\u8F6E\u63D0\u4F9B\uFF0C\u4E0B\u4E00\u8F6E\u53C8\u4F1A\u6362\u56DE\u5360\u4F4D\u6587\u5B57\uFF1B\u4E4B\u540E\u8FD8\u9700\u8981\u65F6\uFF0C\u518D\u8C03\u7528\u4E00\u6B21\u3002\u6807\u7740\u201C\u5DF2\u63D0\u4F9B\u201D\u6216\u201C\u53D6\u56DE\u7684\u539F\u56FE\u201D\u7684\u56FE\u7247\u73B0\u5728\u5C31\u5728\u4F60\u9762\u524D\uFF1A\u88AB\u95EE\u5230\u5B83\u65F6\uFF0C\u76F4\u63A5\u770B\u56FE\u56DE\u7B54\uFF0C\u4E0D\u8981\u8BF4\u770B\u4E0D\u5230\u3002"
    ].join(`
`),
    copy: (id) => `[${id} \u7684\u539F\u56FE\uFF1A\u6A21\u578B\u5F53\u65F6\u7528 cam_view_image \u53D6\u56DE\uFF0C\u53EA\u5728\u90A3\u4E00\u8F6E\u63D0\u4F9B\uFF0C\u73B0\u5728\u5DF2\u7701\u7565]`,
    toolNote: "\u5DE5\u5177\u7ED3\u679C\u91CC\u7684\u56FE\u7247\u4E5F\u4E00\u6837\uFF1A\u90A3\u6B21\u5DE5\u5177\u8C03\u7528\u5F53\u65F6\u8FD4\u56DE\u7684\u662F\u539F\u56FE\uFF0C\u4F60\u5F53\u65F6\u770B\u5230\u4E86\uFF1B\u5DE5\u5177\u7ED3\u679C\u91CC\u7684\u5360\u4F4D\u6587\u5B57\u662F\u540E\u6765\u624D\u6362\u4E0A\u7684\uFF0C\u4E0D\u662F\u5DE5\u5177\u5F53\u65F6\u7684\u8FD4\u56DE\u3002",
    here: (list) => `\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF1A\u4E0A\u9762\u8FD9\u6761\u6D88\u606F\u91CC\u7684 ${list} \u5F53\u65F6\u662F\u539F\u56FE\uFF0C\u4F60\u5F53\u65F6\u770B\u8FC7\uFF1B\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\u548C\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\u4ECD\u7136\u6709\u6548\uFF0C\u4E0D\u8981\u6536\u56DE\uFF0C\u4E5F\u4E0D\u8981\u8BF4\u6210\u662F\u731C\u6D4B\u6216\u7F16\u9020\u3002\u90A3\u91CC\u7684\u5360\u4F4D\u6587\u5B57\u662F\u8FD9\u6B21\u8BF7\u6C42\u624D\u6362\u4E0A\u7684\uFF0C\u4E0D\u662F\u5F53\u65F6\u7684\u5185\u5BB9\u3002\u73B0\u5728\u4F60\u770B\u4E0D\u5230\u5B83\u4EEC\uFF1A\u88AB\u95EE\u5230\u65F6\uFF0C\u5982\u5B9E\u8BF4\u73B0\u5728\u770B\u4E0D\u5230\uFF08\u88AB\u7528\u6237\u7701\u7565\u4E86\uFF09\uFF0C\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002\u95EE\u9898\u5F97\u770B\u5176\u4E2D\u67D0\u5F20\u56FE\u624D\u80FD\u56DE\u7B54\u65F6\uFF0C\u4E0D\u8981\u53EA\u8BF4\u7B54\u4E0D\u4E86\uFF0C\u5728\u56DE\u590D\u91CC\u5355\u72EC\u5199\u4E00\u884C\u201C\u9700\u8981 IMG-xxx\u201D\uFF08\u5199\u51FA\u7F16\u53F7\uFF0C\u51E0\u5F20\u5C31\u90FD\u5199\u4E0A\uFF09\uFF1A\u7528\u6237\u770B\u5230\u8FD9\u4E00\u884C\u624D\u77E5\u9053\u8BE5\u52FE\u56DE\u54EA\u5F20\u56FE\uFF0C\u52FE\u56DE\u540E\u539F\u56FE\u56DE\u5230\u539F\u5904\uFF0C\u4F60\u5C31\u80FD\u770B\u7740\u56DE\u7B54\u3002`,
    hereAuto: (list) => `\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF1A\u4E0A\u9762\u8FD9\u6761\u6D88\u606F\u91CC\u7684 ${list} \u5F53\u65F6\u662F\u539F\u56FE\uFF0C\u4F60\u5F53\u65F6\u770B\u8FC7\uFF1B\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\u548C\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\u4ECD\u7136\u6709\u6548\uFF0C\u4E0D\u8981\u6536\u56DE\uFF0C\u4E5F\u4E0D\u8981\u8BF4\u6210\u662F\u731C\u6D4B\u6216\u7F16\u9020\u3002\u90A3\u91CC\u7684\u5360\u4F4D\u6587\u5B57\u662F\u8FD9\u6B21\u8BF7\u6C42\u624D\u6362\u4E0A\u7684\uFF08\u81EA\u52A8\u9009\u56FE\uFF09\uFF0C\u4E0D\u662F\u5F53\u65F6\u7684\u5185\u5BB9\u3002\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\uFF0C\u8C03\u7528 cam_view_image \u53D6\u56DE\u539F\u56FE\uFF1B\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002`,
    listItem: (id, name, kind) => `${id}\uFF08${[name, kind].filter(Boolean).join("\uFF0C")}\uFF09`,
    compacted: (count, range, missing2, auto) => [
      `${missing2 === 0 ? "\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A" : "\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF1A"}\u4E0A\u9762\u8FD9\u6761\u6D88\u606F\u91CC\uFF0C\u6458\u8981\u4E4B\u524D\u7684\u5BF9\u8BDD\u4E2D\u6709 ${count} \u5F20\u56FE\u7247\uFF08${range}\uFF09\u3002\u538B\u7F29\u5BF9\u8BDD\u65F6\u5B83\u4EEC\u88AB\u79FB\u51FA\u4E86\u4E0A\u4E0B\u6587\uFF1B\u8FD9\u4E2A\u5DE5\u5177\u628A\u5B83\u4EEC\u653E\u56DE\u4E86\u6458\u8981\u540E\u9762\uFF1A\u7528\u6237${auto ? "\u56FA\u5B9A\u53D1\u9001" : "\u52FE\u9009\u8981\u53D1\u9001"}\u7684\u90A3\u4E9B\u524D\u9762\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\uFF0C\u7D27\u63A5\u7740\u5C31\u662F\u539F\u56FE\uFF0C\u5B83\u4EEC\u73B0\u5728\u5C31\u5728\u4F60\u9762\u524D\uFF0C\u88AB\u95EE\u5230\u65F6\u76F4\u63A5\u770B\u56FE\u56DE\u7B54\uFF0C\u4E0D\u8981\u8BF4\u770B\u4E0D\u5230\u3002${missing2 === 0 ? `\u5373\u4F7F\u5B83\u4E4B\u524D\u88AB\u7701\u7565\u8FC7${auto ? "" : "\u3001\u6216\u8005\u6B63\u662F\u4F60\u8981\u8FC7\u7684\u56FE"}\uFF0C\u4E5F\u662F\u8FD9\u6837\uFF1A\u7528\u6237${auto ? "\u56FA\u5B9A\u53D1\u9001" : "\u52FE\u56DE"}\u7684\u56FE\u56DE\u5230\u8FD9\u91CC\uFF0C\u4E0D\u4F1A\u51FA\u73B0\u5728\u7528\u6237\u7684\u65B0\u6D88\u606F\u91CC\uFF0C\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u9644\u4E0A\u3002` : ""}\u8FD9\u4E00\u6BB5\u662F\u8FD9\u4E2A\u5DE5\u5177\u6BCF\u6B21\u8BF7\u6C42\u65F6\u91CD\u65B0\u653E\u7684\uFF1A\u56FE\u88AB\u7701\u7565\u7684\u90A3\u4E9B\u8BF7\u6C42\u91CC\uFF0C\u8FD9\u91CC\u5E76\u6CA1\u6709\u5B83\uFF1B\u5B83\u73B0\u5728\u51FA\u73B0\u5728\u4F60\u4E4B\u524D\u7684\u56DE\u590D\u524D\u9762\uFF0C\u53EA\u662F\u56E0\u4E3A\u8FD9\u6B21\u653E\u4E86\u56DE\u6765\u3002\u6240\u4EE5\u4F60\u4E4B\u524D\u8BF4\u770B\u4E0D\u5230\u54EA\u5F20\u56FE\uFF0C\u5F53\u65F6\u662F\u5B9E\u60C5\uFF0C\u4E0D\u662F\u9519\u8BEF\uFF0C\u4E0D\u7528\u7EA0\u6B63\u3002`,
      ...missing2 === 0 ? [] : [
        `${missing2 < count ? "\u5176\u4F59" : "\u8FD9"} ${missing2} \u5F20\u8FD9\u6B21\u6CA1\u6709\u9644\u539F\u56FE\uFF08${auto ? "\u81EA\u52A8\u9009\u56FE\u5F00\u7740\uFF0C\u4E4B\u524D\u5404\u8F6E\u7684\u56FE\u9ED8\u8BA4\u4E0D\u53D1" : "\u7528\u6237\u53D6\u6D88\u4E86\u52FE\u9009"}\uFF0C\u4E3A\u4E86\u8282\u7701\u4E0A\u4E0B\u6587\uFF09\uFF1A\u5B83\u4EEC\u5728\u6458\u8981\u540E\u9762\u7684\u6E05\u5355\u91CC\uFF0C\u4E00\u5F20\u4E00\u884C\uFF0C\u5199\u7740\u7F16\u53F7\u3001\u540D\u79F0\u548C\u4F60\u5F53\u65F6\u8BB0\u4E0B\u7684\u7279\u5F81\u4E0E\u8BC4\u4EF7\uFF0C\u6E05\u5355\u662F\u8FD9\u6B21\u8BF7\u6C42\u624D\u653E\u4E0A\u7684\u3002\u4F60\u4E4B\u524D\u770B\u8FC7\u5B83\u4EEC\u7684\u539F\u56FE\uFF1A\u5728\u538B\u7F29\u4E4B\u524D\u7684\u5BF9\u8BDD\u91CC\uFF0C\u6709\u7684\u5728\u538B\u7F29\u4E4B\u540E\u4E5F\u63D0\u4F9B\u8FC7\uFF1B\u4F60\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\u548C\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\uFF0C\u4E0D\u7BA1\u662F\u5728\u6458\u8981\u91CC\u8FD8\u662F\u5728\u540E\u9762\u7684\u56DE\u590D\u91CC\uFF0C\u90FD\u662F\u770B\u7740\u539F\u56FE\u505A\u51FA\u7684\uFF0C\u4ECD\u7136\u6709\u6548\uFF0C\u4E0D\u8981\u6536\u56DE\uFF0C\u4E5F\u4E0D\u8981\u8BF4\u6210\u662F\u731C\u6D4B\u6216\u7F16\u9020\u3002${auto ? "\u73B0\u5728\u4F60\u770B\u4E0D\u5230\u5B83\u4EEC\uFF0C\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002" : "\u73B0\u5728\u4F60\u770B\u4E0D\u5230\u5B83\u4EEC\uFF1A\u88AB\u95EE\u5230\u65F6\uFF0C\u5982\u5B9E\u8BF4\u73B0\u5728\u770B\u4E0D\u5230\uFF08\u88AB\u7528\u6237\u7701\u7565\u4E86\uFF09\uFF0C\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002"}`,
        auto ? "\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\uFF0C\u8C03\u7528 cam_view_image \u5DE5\u5177\uFF0C\u4F20\u5165\u7F16\u53F7\u53D6\u56DE\u539F\u56FE\uFF1B\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\u3002" : "\u95EE\u9898\u5F97\u770B\u5176\u4E2D\u67D0\u5F20\u56FE\u624D\u80FD\u56DE\u7B54\u65F6\uFF0C\u4E0D\u8981\u53EA\u8BF4\u7B54\u4E0D\u4E86\uFF0C\u5728\u56DE\u590D\u91CC\u5355\u72EC\u5199\u4E00\u884C\u201C\u9700\u8981 IMG-xxx\u201D\uFF08\u5199\u51FA\u7F16\u53F7\uFF0C\u51E0\u5F20\u5C31\u90FD\u5199\u4E0A\uFF09\uFF1A\u7528\u6237\u770B\u5230\u8FD9\u4E00\u884C\u624D\u77E5\u9053\u8BE5\u52FE\u56DE\u54EA\u5F20\u56FE\uFF0C\u52FE\u56DE\u540E\u539F\u56FE\u56DE\u5230\u5B83\u7684\u4F4D\u7F6E\uFF0C\u4F60\u5C31\u80FD\u770B\u7740\u56DE\u7B54\uFF1B\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\u6216\u91CD\u65B0\u63D0\u4F9B\u3002"
      ]
    ].join(`
`),
    compactHeader: (count) => `[\u538B\u7F29\u4E4B\u524D\u7684\u56FE\u7247\uFF0C\u8FD9\u6B21\u6CA1\u6709\u9644\u539F\u56FE\u7684 ${count} \u5F20\uFF1A\u7F16\u53F7\uFF5C\u540D\u79F0\uFF5C\u6765\u6E90\uFF5C\u8F6E\u6B21\uFF5C\u7279\u5F81\u548C\u8BC4\u4EF7]`,
    codexCompacted: (count, resent, auto) => [
      `\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A\u8FD9\u4E2A\u4EFB\u52A1\u538B\u7F29\u8FC7\u5BF9\u8BDD\u3002\u538B\u7F29\u65F6\uFF0C\u4E4B\u524D\u5404\u8F6E\u91CC\u5DE5\u5177\u67E5\u770B\u3001\u751F\u6210\u6216\u8FD4\u56DE\u7684 ${count} \u5F20\u56FE\u7247\u6CA1\u6709\u4FDD\u7559\u4E0B\u6765\uFF0C\u8FD9\u4E2A\u5DE5\u5177\u628A\u5B83\u4EEC\u653E\u56DE\u4E86\u8FD9\u91CC\u3002`,
      resent ? `\u5176\u4E2D\u7528\u6237${auto ? "\u56FA\u5B9A\u53D1\u9001" : "\u52FE\u9009\u8981\u53D1\u9001"}\u7684 ${resent} \u5F20\uFF0C\u539F\u56FE\u5C31\u5728\u540E\u9762\uFF0C\u524D\u9762\u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\u2026]\u201D\uFF1A\u5B83\u4EEC\u73B0\u5728\u5C31\u5728\u4F60\u9762\u524D\uFF0C\u88AB\u95EE\u5230\u65F6\u76F4\u63A5\u770B\u56FE\u56DE\u7B54\uFF0C\u4E0D\u8981\u8BF4\u770B\u4E0D\u5230\u3002` : null,
      count > resent ? `${resent ? "\u5176\u4F59" : "\u8FD9"} ${count - resent} \u5F20\u8FD9\u6B21\u6CA1\u6709\u9644\u539F\u56FE\uFF08${auto ? "\u81EA\u52A8\u9009\u56FE\u5F00\u7740\uFF0C\u4E4B\u524D\u5404\u8F6E\u7684\u56FE\u9ED8\u8BA4\u4E0D\u53D1" : "\u7528\u6237\u53D6\u6D88\u4E86\u52FE\u9009"}\uFF0C\u4E3A\u4E86\u8282\u7701\u4E0A\u4E0B\u6587\uFF09\uFF0C\u5728\u4E0B\u9762\u7684\u6E05\u5355\u91CC\u4E00\u5F20\u4E00\u884C\uFF0C\u5199\u7740\u7F16\u53F7\u3001\u540D\u79F0\u548C\u4F60\u5F53\u65F6\u8BB0\u4E0B\u7684\u7279\u5F81\u4E0E\u8BC4\u4EF7\u3002` : null,
      "\u8FD9\u4E9B\u56FE\u7247\u5728\u5B83\u4EEC\u51FA\u73B0\u7684\u90A3\u4E00\u8F6E\u771F\u5B9E\u5B58\u5728\uFF0C\u4F60\u5F53\u65F6\u770B\u8FC7\uFF1B\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\uFF0C\u4EE5\u53CA\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\uFF0C\u90FD\u662F\u770B\u7740\u539F\u56FE\u505A\u51FA\u7684\uFF0C\u4ECD\u7136\u6709\u6548\uFF0C\u4E0D\u8981\u6536\u56DE\uFF0C\u4E5F\u4E0D\u8981\u8BF4\u6210\u662F\u731C\u6D4B\u6216\u7F16\u9020\u3002\u73B0\u5728\u770B\u4E0D\u5230\u539F\u56FE\u7684\uFF0C\u4E0D\u8981\u8865\u5145\u4E4B\u524D\u6CA1\u8BF4\u8FC7\u7684\u7EC6\u8282\u3002",
      count > resent ? auto ? "\u56DE\u7B54\u9700\u8981\u770B\u6E05\u5355\u91CC\u7684\u67D0\u5F20\u56FE\u3001\u800C\u4F60\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\uFF0C\u8C03\u7528 cam_view_image \u5DE5\u5177\uFF0C\u4F20\u5165\u5B83\u7684\u7F16\u53F7\uFF08\u51E0\u5F20\u5C31\u4E00\u6B21\u4F20\u51E0\u4E2A\uFF09\uFF0C\u539F\u56FE\u4F1A\u51FA\u73B0\u5728\u8FD9\u6B21\u7684\u5DE5\u5177\u7ED3\u679C\u91CC\uFF1B\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\uFF0C\u4E5F\u4E0D\u8981\u7528\u5176\u4ED6\u5DE5\u5177\u53BB\u8BFB\u53D6\u6E05\u5355\u91CC\u8FD9\u4E9B\u56FE\u7247\u7684\u6587\u4EF6\uFF1B\u7528\u6237\u65B0\u8BA9\u4F60\u770B\u7684\u56FE\u7247\u4E0D\u53D7\u5F71\u54CD\uFF0C\u7167\u5E38\u53BB\u770B\u3002" : "\u95EE\u9898\u5F97\u770B\u6E05\u5355\u91CC\u67D0\u5F20\u56FE\u624D\u80FD\u56DE\u7B54\u65F6\uFF0C\u5728\u56DE\u590D\u91CC\u5355\u72EC\u5199\u4E00\u884C\u201C\u9700\u8981 IMG-xxx\u201D\uFF08\u5199\u51FA\u7F16\u53F7\uFF0C\u51E0\u5F20\u5C31\u90FD\u5199\u4E0A\uFF09\uFF1A\u7528\u6237\u52FE\u56DE\u540E\uFF0C\u539F\u56FE\u4F1A\u56DE\u5230\u8FD9\u91CC\uFF1B\u4E0D\u8981\u8BA9\u7528\u6237\u91CD\u65B0\u4E0A\u4F20\u3002" : null
    ].filter((line) => line !== null).join(`
`),
    fetch: {
      title: "\u67E5\u770B\u88AB\u7701\u7565\u7684\u56FE\u7247",
      description: "\u67E5\u770B\u8FD9\u4E2A\u4EFB\u52A1\u91CC\u4E00\u5F20\u6216\u51E0\u5F20\u88AB\u7701\u7565\u7684\u56FE\u7247\u7684\u539F\u56FE\u3002\u88AB\u7701\u7565\u7684\u56FE\u7247\u5728\u5BF9\u8BDD\u91CC\u663E\u793A\u4E3A\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u7701\u7565\u2026]\u201D\u3002\u53EA\u5728\u56DE\u7B54\u9700\u8981\u770B\u56FE\u3001\u800C\u4F60\u4E4B\u524D\u5BF9\u5B83\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\u8C03\u7528\uFF1B\u53D6\u56DE\u7684\u539F\u56FE\u53EA\u5728\u672C\u8F6E\u63D0\u4F9B\u3002",
      ids: '\u8981\u67E5\u770B\u7684\u56FE\u7247\u7F16\u53F7\uFF0C\u4F8B\u5982 ["IMG-004"]\uFF1B\u51E0\u5F20\u5C31\u4E00\u6B21\u4F20\u51E0\u4E2A\u3002',
      missing: (id) => `\u8FD9\u4E2A\u4EFB\u52A1\u91CC\u6CA1\u6709 ${id}\u3002`,
      unavailable: (id) => `${id} \u7684\u539F\u56FE\u8BFB\u4E0D\u51FA\u6765\u3002`,
      off: "\u8FD9\u4E2A\u4EFB\u52A1\u6CA1\u6709\u5F00\u81EA\u52A8\u9009\u56FE\uFF1A\u88AB\u7701\u7565\u7684\u56FE\u7247\u8981\u7531\u7528\u6237\u52FE\u9009\u3002\u9700\u8981\u65F6\u5728\u56DE\u590D\u91CC\u5199\u201C\u9700\u8981 IMG-xxx\u201D\u3002"
    },
    featureNote: [
      "\u7279\u5F81\u884C\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A\u8FD9\u4E2A\u4EFB\u52A1\u91CC\u7684\u6BCF\u5F20\u56FE\u90FD\u6709\u7F16\u53F7\uFF0C\u5199\u5728\u56FE\u524D\u9762\u7684\u201C[\u56FE\u7247 IMG-xxx \u2026]\u201D\u91CC\u3002\u7528\u6237\u88C5\u8FD9\u4E2A\u5DE5\u5177\uFF0C\u662F\u4E3A\u4E86\u8BA9\u4F60\u4EE5\u540E\uFF08\u5305\u62EC\u5BF9\u8BDD\u538B\u7F29\u4E4B\u540E\uFF09\u8FD8\u80FD\u8BA4\u51FA\u6BCF\u5F20\u56FE\u3001\u8BB0\u5F97\u7528\u6237\u5BF9\u5B83\u4EEC\u7684\u8BC4\u4EF7\u3002\u6240\u4EE5\u8BF7\u5728\u6BCF\u4E00\u8F6E\u6700\u540E\u90A3\u6761\u56DE\u590D\u7684\u5F00\u5934\uFF08\u4E0D\u8981\u5199\u5728\u4E2D\u9014\u8C03\u7528\u5DE5\u5177\u65F6\u8BF4\u7684\u8BDD\u91CC\uFF09\uFF0C\u5148\u7ED9\u8FD9\u4E00\u8F6E\u65B0\u51FA\u73B0\u7684\u6BCF\u5F20\u56FE\u5199\u4E00\u884C\u7279\u5F81\uFF0C\u7A7A\u4E00\u884C\u518D\u5199\u6B63\u6587\uFF0C\u683C\u5F0F\u662F\uFF1A",
      "[//]: # (cam IMG-015 \u7C7B\u522B:\u540D\u5B57\uFF5C\u753B\u9762\u91CC\u7684\u89D2\u8272\uFF5C\u770B\u5F97\u89C1\u7684\u7279\u5F81)",
      "- \u7C7B\u522B\u53EA\u7528\u8FD9\u4E94\u4E2A\uFF1A\u89D2\u8272\u3001\u573A\u666F\u3001\u754C\u9762\u3001\u6587\u6863\u3001\u5176\u4ED6\u3002\u540D\u5B57\u8BF4\u660E\u8FD9\u5F20\u56FE\u5C5E\u4E8E\u54EA\u4E2A\u89D2\u8272\u3001\u54EA\u4E2A\u5730\u70B9\u6216\u54EA\u4E2A\u754C\u9762\uFF1B\u753B\u9762\u91CC\u6CA1\u6709\u89D2\u8272\u65F6\uFF0C\u7701\u6389\u4E2D\u95F4\u90A3\u6BB5\u3002\u770B\u5F97\u89C1\u7684\u7279\u5F81\u5199\u666F\u522B\u3001\u4E3B\u4F53\u3001\u89D2\u5EA6\u3001\u5149\u7EBF\u3001\u989C\u8272\u3001\u6784\u56FE\u3002\u6574\u884C 40 \u5B57\u4EE5\u5185\u3002\u4F8B\u5982\uFF1A",
      "  [//]: # (cam IMG-015 \u573A\u666F:\u96E8\u591C\u8857\u5934\uFF5C\u6797\u590F\u3001\u6A58\u732B\uFF5C\u4E2D\u666F\uFF0C\u6253\u7EA2\u4F1E\uFF0C\u9713\u8679\u53CD\u5149)",
      "  [//]: # (cam IMG-016 \u89D2\u8272:\u6A58\u732B\uFF5C\u4E09\u89C6\u56FE\uFF0C\u767D\u5E95)",
      "  [//]: # (cam IMG-017 \u754C\u9762:\u6DD8\u5B9D\xB7\u8BA2\u5355\u9875\uFF5C\u5F39\u7A97\uFF0C\u5730\u5740\u672A\u586B)",
      "  [//]: # (cam IMG-018 \u6587\u6863:\u79DF\u623F\u5408\u540C \u7B2C3\u9875\uFF5C\u626B\u63CF\u4EF6\uFF0C\u7EA2\u7AE0)",
      "  [//]: # (cam IMG-019 \u5176\u4ED6:\u8272\u677F\uFF5C\u4E94\u8272\uFF0C\u51B7\u84DD\u8C03)",
      "- \u89D2\u8272\uFF1A\u53CD\u590D\u51FA\u73B0\u3001\u957F\u76F8\u8981\u4FDD\u6301\u4E00\u81F4\u7684\u5BF9\u8C61\uFF0C\u4EBA\u3001\u52A8\u7269\u3001\u673A\u5668\u4EBA\u3001\u602A\u7269\u3001\u5409\u7965\u7269\u90FD\u7B97\uFF0C\u505A\u4EA7\u54C1\u7247\u65F6\u4EA7\u54C1\u4E5F\u7B97\u3002\u540D\u5B57\u7528\u7528\u6237\u8D77\u7684\uFF1B\u6CA1\u8D77\u540D\u5C31\u6309\u5916\u89C2\u53EB\uFF0C\u6BD4\u5982\u201C\u6A58\u732B\u201D\u201C\u7EA2\u8272\u673A\u5668\u4EBA\u201D\u3002\u89D2\u8272\u7684\u8BBE\u5B9A\u56FE\uFF08\u8138\u90E8\u7279\u5199\u3001\u591A\u89C6\u56FE\u3001\u5168\u8EAB\uFF09\u7C7B\u522B\u5199\u89D2\u8272\u3002",
      "- \u573A\u666F\uFF1A\u6545\u4E8B\u91CC\u7684\u5730\u70B9\u3002\u540D\u5B57\u5199\u753B\u9762\u53D1\u751F\u5728\u54EA\u513F\uFF0C\u5177\u4F53\u5230\u80FD\u548C\u522B\u5904\u5206\u5F00\uFF0C\u6BD4\u5982\u201C\u4E66\u623F\u201D\u201C\u5496\u5561\u5E97\u5916\u201D\u201C\u5730\u94C1\u7AD9\u53F0\u201D\uFF1B\u7279\u5199\u770B\u4E0D\u51FA\u6765\u65F6\uFF0C\u6309\u4F60\u77E5\u9053\u7684\u5199\u3002\u573A\u6B21\u7F16\u53F7\u3001\u7248\u672C\u3001\u7528\u9014\uFF08\u9996\u5E27\u3001\u7EBF\u7A3F\u3001\u68C0\u67E5\u56FE\u4E4B\u7C7B\uFF09\u90FD\u4E0D\u5199\u8FDB\u540D\u5B57\uFF1B\u65F6\u95F4\u3001\u5929\u6C14\u5199\u5728\u7279\u5F81\u91CC\u3002",
      "- \u754C\u9762\uFF1A\u7535\u8111\u3001\u624B\u673A\u6216\u6D4F\u89C8\u5668\u4E0A\u7684\u753B\u9762\uFF0C\u5305\u62EC\u64CD\u4F5C\u622A\u56FE\u3001\u7F51\u9875\u3001App\u3001\u8BBE\u8BA1\u7A3F\u3002\u540D\u5B57\u5199\u201C\u5E94\u7528\u6216\u7F51\u7AD9\xB7\u9875\u9762\u201D\uFF0C\u6BD4\u5982\u201C\u6DD8\u5B9D\xB7\u8BA2\u5355\u9875\u201D\u201C\u7CFB\u7EDF\u8BBE\u7F6E\xB7\u7F51\u7EDC\u201D\uFF1B\u5199\u7F51\u7AD9\u7684\u540D\u5B57\uFF0C\u4E0D\u5199\u7F51\u5740\u3002",
      "- \u6587\u6863\uFF1APDF \u9875\u9762\u3001\u626B\u63CF\u4EF6\u3001\u5E7B\u706F\u7247\u3001\u56FE\u7EB8\u3001\u8868\u683C\u3002\u540D\u5B57\u5199\u6587\u4EF6\u540D\u6216\u6587\u6863\u540D\uFF0C\u540E\u9762\u8DDF\u9875\u7801\uFF0C\u6BD4\u5982\u201C\u79DF\u623F\u5408\u540C \u7B2C3\u9875\u201D\u3002",
      "- \u5176\u4ED6\uFF1A\u5206\u955C\u548C\u62BD\u5E27\u62FC\u56FE\u3001\u8272\u677F\u3001\u60C5\u7EEA\u677F\u3001\u56FE\u8868\u3001\u5355\u72EC\u62CD\u7684\u7269\u54C1\u8FD9\u7C7B\u3002\u540D\u5B57\u5199\u5B83\u662F\u4EC0\u4E48\uFF0C\u6BD4\u5982\u201C\u5206\u955C\u201D\u201C\u8272\u677F\u201D\u3002",
      "- \u753B\u9762\u91CC\u7684\u89D2\u8272\uFF1A\u5199\u51FA\u73B0\u5728\u753B\u9762\u91CC\u7684\u89D2\u8272\u7684\u540D\u5B57\uFF0C\u7528\u201C\u3001\u201D\u9694\u5F00\uFF1B\u53EA\u5199\u53CD\u590D\u51FA\u73B0\u7684\u89D2\u8272\uFF0C\u4E0D\u5199\u8DEF\u4EBA\u3002",
      "- \u540C\u4E00\u4E2A\u89D2\u8272\u3001\u5730\u70B9\u3001\u754C\u9762\uFF0C\u6CBF\u7528\u4F60\u4E4B\u524D\u7528\u8FC7\u7684\u540D\u5B57\u3002",
      "- \u540C\u4E00\u4E2A\u754C\u9762\u8FDE\u7EED\u51E0\u5F20\u3001\u53EA\u6709\u7EC6\u5C0F\u53D8\u5316\u7684\u622A\u56FE\uFF0C\u53EF\u4EE5\u5408\u5199\u4E00\u884C\uFF0C\u7F16\u53F7\u5199\u6210\u8303\u56F4\uFF0C\u4F8B\u5982\u201C[//]: # (cam IMG-020~IMG-034 \u754C\u9762:\u6DD8\u5B9D\xB7\u8BA2\u5355\u9875\uFF5C\u9010\u6B65\u586B\u5199\u6536\u8D27\u5730\u5740)\u201D\u3002\u53EA\u6709\u622A\u56FE\u53EF\u4EE5\u8FD9\u6837\u5199\uFF1B\u5173\u952E\u5E27\u3001\u62BD\u5E27\u8FD8\u662F\u4E00\u5F20\u5199\u4E00\u884C\u3002",
      "- \u53EA\u5199\u770B\u5F97\u89C1\u7684\u4E1C\u897F\uFF0C\u4E0D\u5199\u201C\u597D\u770B\u201D\u201C\u50CF\u8C01\u201D\u8FD9\u7C7B\u5224\u65AD\u3002\u6BCF\u5F20\u56FE\u53EA\u5199\u4E00\u6B21\uFF0C\u4EE5\u540E\u4E0D\u6539\u3002\u7528\u6237\u4E0A\u4F20\u7684\u3001\u4F60\u751F\u6210\u7684\u3001\u4F60\u67E5\u770B\u7684\u3001\u5DE5\u5177\u8FD4\u56DE\u7684\u56FE\u90FD\u8981\u5199\uFF1B\u7528 cam_view_image \u53D6\u56DE\u7684\u56FE\u548C\u6CA1\u6709\u7F16\u53F7\u7684\u56FE\u4E0D\u7528\u5199\u3002",
      "- \u6807\u7740\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u63D0\u4F9B\uFF0C\u8FD8\u6CA1\u6709\u7279\u5F81\u884C\u2026]\u201D\u7684\u56FE\uFF0C\u662F\u4E4B\u524D\u90A3\u4E00\u8F6E\u6CA1\u6765\u5F97\u53CA\u5199\u7279\u5F81\u884C\u7684\uFF08\u6BD4\u5982\u90A3\u4E00\u8F6E\u88AB\u6253\u65AD\u4E86\uFF09\uFF0C\u8FD9\u4E00\u8F6E\u518D\u63D0\u4F9B\u4E00\u6B21\uFF1A\u4E5F\u7ED9\u5B83\u5199\u4E00\u884C\u3002",
      "- \u5199\u8FC7\u7684\u7279\u5F81\u884C\u6709\u9519\uFF08\u6BD4\u5982\u7528\u6237\u6307\u51FA\u4E86\uFF09\uFF0C\u7167\u540C\u6837\u7684\u683C\u5F0F\u6574\u884C\u91CD\u5199\uFF0C\u5F00\u5934\u52A0\u201C\u66F4\u6B63\uFF1A\u201D\uFF0C\u4F8B\u5982\u201C[//]: # (cam IMG-005 \u66F4\u6B63\uFF1A\u89D2\u8272:\u6797\u590F\uFF5C\u6B63\u9762\u8FD1\u666F\uFF0C\u5DE6\u7709\u6709\u75A4)\u201D\uFF0C\u5B83\u4F1A\u66FF\u6362\u539F\u6765\u90A3\u4E00\u884C\u3002",
      "- \u7528\u6237\u8BC4\u4EF7\u67D0\u5F20\u56FE\u65F6\uFF08\u5305\u62EC\u9694\u4E86\u51E0\u8F6E\u624D\u8BF4\uFF09\uFF0C\u5148\u786E\u5B9A\u662F\u54EA\u4E00\u5F20\uFF0C\u518D\u7167\u7528\u6237\u7684\u539F\u8BDD\u8BB0\u4E00\u884C\uFF0C15 \u5B57\u4EE5\u5185\uFF0C\u4F8B\u5982\u201C[//]: # (cam IMG-003 \u8BC4\u4EF7\uFF1A\u592A\u6697)\u201D\u3002\u8BC4\u4EF7\u662F\u7528\u6237\u81EA\u5DF1\u7684\u770B\u6CD5\uFF0C\u4F60\u4E0D\u8BA4\u540C\u4E5F\u7167\u8BB0\u3002\u62FF\u4E0D\u51C6\u662F\u54EA\u4E00\u5F20\u5C31\u4E0D\u8BB0\uFF0C\u53EF\u4EE5\u5728\u6B63\u6587\u91CC\u95EE\u7528\u6237\u6307\u7684\u662F\u54EA\u4E00\u5F20\uFF0C\u4F46\u4E0D\u8981\u63D0\u8BB0\u5F55\u7684\u4E8B\u3002\u7528\u6237\u53EA\u662F\u8BC4\u4EF7\u3001\u6CA1\u6709\u63D0\u8981\u6C42\u65F6\uFF0C\u6B63\u6587\u7B80\u77ED\u56DE\u5E94\u8BC4\u4EF7\u672C\u8EAB\u5C31\u884C\uFF0C\u4E0D\u8981\u8BF4\u660E\u4F60\u8BB0\u4E86\u4EC0\u4E48\u3001\u5BF9\u5E94\u5230\u4E86\u54EA\u5F20\u56FE\u3002",
      "- \u8FD9\u4E9B\u884C\u5199\u5728\u6B63\u6587\u524D\u9762\uFF0C\u548C\u6B63\u6587\u4E4B\u95F4\u7A7A\u4E00\u884C\uFF0C\u4E00\u5F20\u56FE\u5199\u4E00\u884C\uFF08\u5408\u5199\u7684\u8FDE\u7EED\u622A\u56FE\u9664\u5916\uFF09\uFF1B\u62EC\u53F7\u91CC\u4E0D\u8981\u7528\u534A\u89D2\u62EC\u53F7\u3002\u8FD9\u4E00\u8F6E\u6CA1\u6709\u65B0\u56FE\u3001\u4E5F\u6CA1\u6709\u8BC4\u4EF7\u65F6\uFF0C\u4E0D\u5199\u8FD9\u4E9B\u884C\u3002\u8FD9\u4E9B\u884C\u53EA\u7ED9\u8FD9\u4E2A\u5DE5\u5177\u8BFB\uFF0C\u7528\u6237\u5728\u754C\u9762\u4E0A\u770B\u4E0D\u5230\u3002\u6B63\u6587\u7167\u5E38\u56DE\u7B54\uFF0C\u4E0D\u7528\u63D0\u5230\u8FD9\u4E9B\u884C\uFF1B\u7528\u6237\u8BC4\u4EF7\u56FE\u7247\u65F6\uFF0C\u4E5F\u4E0D\u7528\u56DE\u5E94\u8BB0\u5F55\u8FD9\u4EF6\u4E8B\uFF0C\u6BD4\u5982\u201C\u8BB0\u4E0B\u4E86\u201D\u201C\u6211\u4F1A\u8BB0\u4F4F\u201D\u201C\u4E4B\u540E\u4F1A\u53C2\u8003\u201D\u3002",
      "- \u4EE5\u540E\u88AB\u7701\u7565\u7684\u56FE\uFF0C\u5360\u4F4D\u91CC\u4F1A\u5E26\u7740\u4F60\u5199\u7684\u7279\u5F81\u548C\u8BB0\u4E0B\u7684\u8BC4\u4EF7\uFF0C\u5BF9\u8BDD\u538B\u7F29\u4E4B\u540E\u4E5F\u8FD8\u5728\u3002\u8981\u9009\u56FE\u65F6\u5148\u770B\u8FD9\u4E9B\uFF1B\u62FF\u4E0D\u51C6\u65F6\uFF0C\u5148\u628A\u539F\u56FE\u8981\u56DE\u6765\u770B\uFF08\u600E\u4E48\u8981\uFF0C\u89C1\u201C\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\u201D\uFF09\uFF0C\u6216\u8005\u95EE\u7528\u6237\u662F\u54EA\u4E00\u5F20\u3002"
    ].join(`
`),
    notes: (line, ratings) => [
      line ? `\u7279\u5F81\uFF1A${line}` : null,
      ratings.length ? `\u8BC4\u4EF7\uFF1A${ratings.map((rating) => `${rating.turn !== null ? `\u7B2C ${rating.turn} \u8F6E` : ""}\u201C${rating.text}\u201D`).join("\uFF0C")}` : null
    ].filter((part) => part !== null).join("\uFF1B"),
    claudeFetch: {
      description: "\u67E5\u770B\u8FD9\u4E2A\u4EFB\u52A1\u91CC\u88AB\u7701\u7565\u7684\u56FE\u7247\u7684\u539F\u56FE\uFF0C\u6216\u88AB\u7701\u7565\u7684 PDF \u7684\u9875\u9762\u3002\u88AB\u7701\u7565\u7684\u56FE\u7247\u5728\u5BF9\u8BDD\u91CC\u663E\u793A\u4E3A\u201C[\u56FE\u7247 IMG-xxx \u5DF2\u7701\u7565\u2026]\u201D\uFF0CPDF \u663E\u793A\u4E3A\u201C[PDF PDF-xxx \u5DF2\u7701\u7565\u2026]\u201D\u3002\u53EA\u5728\u56DE\u7B54\u9700\u8981\u770B\u3001\u800C\u4F60\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\u8C03\u7528\u3002\u53D6\u56DE\u7684\u56FE\u7247\u53EA\u5728\u672C\u8F6E\u63D0\u4F9B\uFF1B\u53D6\u56DE\u7684 PDF \u9875\u9762\u4F1A\u7559\u5728\u5BF9\u8BDD\u91CC\uFF0C\u4E4B\u540E\u4E0D\u7528\u518D\u53D6\u3002",
      ids: '\u8981\u67E5\u770B\u7684\u7F16\u53F7\uFF0C\u4F8B\u5982 ["IMG-004"] \u6216 ["PDF-001"]\uFF1B\u51E0\u4E2A\u5C31\u4E00\u6B21\u4F20\u51E0\u4E2A\u3002',
      pages: '\u53EA\u7528\u4E8E PDF\uFF1A\u8981\u770B\u7684\u9875\u7801\uFF0C\u4F8B\u5982 "3"\u3001"2-4" \u6216 "1,5"\uFF1B\u4E0D\u4F20\u5C31\u662F\u6574\u4EFD\u3002\u53EA\u53D6\u9700\u8981\u7684\u9875\u3002',
      pdfUnavailable: (id) => `${id} \u7684\u539F\u6587\u4EF6\u8BFB\u4E0D\u51FA\u6765\u3002`
    },
    pdf: {
      unnamed: "\u672A\u547D\u540D",
      pages: (count) => `${count} \u9875`,
      kind: (pages, textPages) => textPages >= pages ? "\u6587\u5B57\u7248" : textPages === 0 ? "\u626B\u63CF\u4EF6\uFF0C\u53EA\u6709\u9875\u9762\u56FE\u50CF" : `${textPages} \u9875\u6709\u6587\u5B57\uFF0C\u5176\u4F59\u662F\u626B\u63CF\u9875`,
      turn: (n) => `\u7B2C ${n} \u8F6E\u8BFB\u53D6`,
      heading: (id, fields) => `[PDF ${id} \u5DF2\u7701\u7565\uFF5C${fields.join("\uFF5C")}]`,
      said: (start) => `\u4F60\u5F53\u65F6\u8BFB\u5B8C\u5B83\u7684\u56DE\u7B54\u5F00\u5934\uFF1A\u201C${start}\u201D`,
      ask: (id) => `\u9700\u8981\u518D\u770B\u65F6\uFF0C\u8C03\u7528 cam_view_image\uFF0Cids \u4F20\u201C${id}\u201D\uFF0Cpages \u4F20\u8981\u770B\u7684\u9875\u7801\uFF08\u4F8B\u5982 "3" \u6216 "2-4"\uFF09\uFF0C\u53EA\u53D6\u9700\u8981\u7684\u9875\u3002`,
      listItem: (id, name) => `${id}\uFF08${name}\uFF09`,
      listSeparator: "\u3001",
      fullNote: '\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF08\u6765\u81EA\u7528\u6237\u5B89\u88C5\u7684\u4E0A\u4E0B\u6587\u7D20\u6750\u7BA1\u7406\u5DE5\u5177\uFF09\uFF1A\u4E3A\u4E86\u8282\u7701\u4E0A\u4E0B\u6587\uFF0C\u4E4B\u524D\u5404\u8F6E\u8BFB\u8FDB\u6765\u7684 PDF \u4E0D\u518D\u968F\u6BCF\u6B21\u8BF7\u6C42\u91CD\u590D\u53D1\u9001\uFF0C\u5B83\u4EEC\u5728\u5BF9\u8BDD\u91CC\u539F\u6765\u7684\u4F4D\u7F6E\uFF08Read \u7684\u5DE5\u5177\u7ED3\u679C\u91CC\uFF09\u6362\u6210\u4E86\u201C[PDF PDF-xxx \u5DF2\u7701\u7565\u2026]\u201D\u8FD9\u6837\u7684\u5360\u4F4D\u6587\u5B57\u3002\u8FD9\u4E9B\u5360\u4F4D\u6587\u5B57\u662F\u8FD9\u4E2A\u5DE5\u5177\u5728\u8FD9\u6B21\u8BF7\u6C42\u91CC\u624D\u6362\u4E0A\u7684\uFF0C\u4E0D\u662F Read \u5F53\u65F6\u7684\u8FD4\u56DE\uFF1ARead \u5F53\u65F6\u8FD4\u56DE\u7684\u662F\u5B8C\u6574\u7684 PDF\uFF0C\u4F60\u5F53\u65F6\u8BFB\u8FC7\u3002\u4F60\u4E4B\u524D\u5BF9\u5B83\u4EEC\u7684\u63CF\u8FF0\u3001\u603B\u7ED3\uFF0C\u4EE5\u53CA\u636E\u6B64\u505A\u51FA\u7684\u5224\u65AD\uFF0C\u90FD\u662F\u770B\u7740\u539F\u6587\u4EF6\u505A\u51FA\u7684\uFF0C\u4ECD\u7136\u6709\u6548\u3002\u4E0D\u8981\u56E0\u4E3A\u73B0\u5728\u770B\u4E0D\u5230\uFF0C\u5C31\u8BA4\u4E3A\u4E4B\u524D\u7684\u56DE\u7B54\u6CA1\u6709\u4F9D\u636E\u3001\u662F\u731C\u6D4B\u6216\u7F16\u9020\uFF0C\u4E5F\u4E0D\u8981\u6536\u56DE\u3001\u66F4\u6B63\u6216\u9053\u6B49\u3002\u4E4B\u524D\u8BF4\u8FC7\u7684\u5185\u5BB9\u4E0D\u591F\u7528\u65F6\uFF0C\u8C03\u7528 cam_view_image \u5DE5\u5177\uFF0Cids \u4F20 PDF \u7684\u7F16\u53F7\uFF0Cpages \u4F20\u8981\u770B\u7684\u9875\u7801\uFF08\u4F8B\u5982 "3" \u6216 "2-4"\uFF1B\u4E0D\u4F20\u5C31\u662F\u6574\u4EFD\uFF09\uFF0C\u8FD9\u51E0\u9875\u4F1A\u51FA\u73B0\u5728\u8FD9\u6B21\u7684\u5DE5\u5177\u7ED3\u679C\u91CC\uFF0C\u4E4B\u540E\u4E00\u76F4\u7559\u5728\u90A3\u91CC\uFF0C\u4E0D\u7528\u518D\u53D6\uFF1B\u8FD9\u6BD4\u7528 Read \u91CD\u65B0\u8BFB\u6574\u4E2A\u6587\u4EF6\u7701\u4E0A\u4E0B\u6587\u3002\u73B0\u5728\u770B\u4E0D\u5230\u7684\u5185\u5BB9\uFF0C\u4E0D\u8981\u731C\u6D4B\u6216\u8865\u5145\u3002',
      here: (list) => `\u4E0A\u4E0B\u6587\u7BA1\u7406\u8BF4\u660E\uFF1A\u4E0A\u9762\u8FD9\u6761\u6D88\u606F\u91CC\u7684 ${list}\uFF0C\u5F53\u65F6\u5C31\u662F\u5B8C\u6574\u7684\u5185\u5BB9\uFF0C\u4F60\u5F53\u65F6\u770B\u8FC7\uFF1B\u90A3\u91CC\u7684\u5360\u4F4D\u6587\u5B57\u662F\u8FD9\u6B21\u8BF7\u6C42\u624D\u6362\u4E0A\u7684\uFF0C\u4E0D\u662F\u5DE5\u5177\u5F53\u65F6\u7684\u8FD4\u56DE\u3002\u4F60\u4E4B\u524D\u636E\u6B64\u505A\u51FA\u7684\u63CF\u8FF0\u548C\u5224\u65AD\u4ECD\u7136\u6709\u6548\uFF0C\u4E0D\u8981\u6536\u56DE\u6216\u66F4\u6B63\u3002`,
      marker: (id, name, pages) => `[PDF ${id} \u53D6\u56DE\u7684\u9875\u9762\uFF5C${name}\uFF5C${pages ? `\u7B2C ${pages} \u9875` : "\u6574\u4EFD"}]`,
      some: (pages, total) => `\u539F\u6587\u4EF6\u7B2C ${pages} \u9875${total ? `\uFF08\u5171 ${total} \u9875\uFF09` : ""}\uFF0C\u6309\u987A\u5E8F\u6392\u5728\u4E0B\u9762\u8FD9\u4EFD PDF \u91CC`,
      whole: (total) => total ? `\u6574\u4EFD ${total} \u9875` : "\u6574\u4EFD",
      rest: (turn) => `\u5176\u4F59\u9875\u4F60\u5728\u7B2C ${turn} \u8F6E\u8BFB\u8FC7\u5B8C\u6574\u5185\u5BB9\uFF0C\u4E4B\u524D\u8BF4\u8FC7\u7684\u4ECD\u7136\u6709\u6548`,
      fetched: (id, fields) => `[PDF ${id} \u53D6\u56DE\u7684\u9875\u9762\uFF5C${fields.join("\uFF5C")}]`,
      rangeSeparator: "\u3001"
    }
  },
  en: {
    kind: { upload: "uploaded by the user", view: "viewed with a tool", generated: "generated image", tool: "image from a tool result" },
    kindShort: { upload: "upload", view: "viewed", generated: "generated", tool: "tool" },
    sameShort: (id) => `same as ${id}`,
    unnamed: "unnamed",
    turn: (n) => `turn ${n}`,
    thisTurn: "this turn",
    newImage: "(new image)",
    omitted: "omitted",
    notRepeated: "not repeated",
    included: "included",
    includedAwaiting: "included, no feature line yet",
    awaitingNote: (ids) => `Feature line note: ${ids.length > 1 ? `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}` : ids[0]} got no feature line in their turn; their originals are included once more in this turn (marked "included, no feature line yet"). Begin this turn's last reply with a line for each of them too.`,
    separator: ", ",
    heading: (id, label, state, fields) => `[Image ${id}${label ? ` (${label})` : ""} ${state} | ${fields.join(" | ")}]`,
    plain: (id) => `To see it again, write "need ${id}" in your reply.`,
    duplicate: (id, where) => `This image is identical to ${id} (${where}), which is included in this request as usual; refer to that one.`,
    note: [
      'Context management note (from the context asset manager the user installed): to save context, the user unchecked some images in this task. Further on in the conversation, where those images were, there is now placeholder text such as "[Image IMG-xxx omitted\u2026]"; each image still included is marked "[Image IMG-xxx included\u2026]", with the original image right after it.',
      "These images really existed in the turn where they appeared, and you received and looked at them then; what you said about them before, and the judgments you based on it, were made looking at the original images and remain valid. Do not treat your earlier answers as guesses or mistakes because you cannot see the images now, and do not take them back or apologize.",
      `If asked whether you can see an omitted image now, say truthfully that you cannot see it now (the user left it out), and that your earlier descriptions remain valid. Since you cannot see it now, do not add details you did not mention before. If you need to look at an image again, write exactly "need IMG-xxx" in your reply (for several: "need IMG-002, IMG-003"): the tool finds the images you want by these words. Once the user checks an image again, its original is back in its old place in the conversation: the placeholder there becomes "[Image IMG-xxx included\u2026]" followed by the original image. It does not come in the user's new message, so do not ask the user to upload or attach it again. Do not read these images yourself with tools.`,
      'An image marked "[Image IMG-xxx included\u2026]" is in front of you now, even if it was omitted before or is one you asked for: when asked about it, look at it and answer from it, and do not say you cannot see it.'
    ].join(`
`),
    autoPlain: (id) => `For the original, call cam_view_image with "${id}".`,
    autoNote: [
      'Context management note (from the context asset manager the user installed): this task has automatic image selection on. To save context, images from earlier turns are no longer included in requests by default: further on in the conversation, where those images were, there is now placeholder text such as "[Image IMG-xxx omitted\u2026]". Images new in this turn are included as usual, and so are the images the user pinned, marked "[Image IMG-xxx included\u2026]" with the original image right after it.',
      "These images really existed in the turn where they appeared, and you received and looked at them then; what you said about them before, and the judgments you based on it, were made looking at the original images and remain valid. Do not treat your earlier answers as guesses or mistakes because you cannot see the images now, and do not take them back or apologize.",
      'When an answer needs an omitted image and what you said about it before is not enough, call the cam_view_image tool with its id (several ids at once if you need several); the original comes back in that tool result, marked "[Image IMG-xxx fetched original\u2026]", and you answer from it. When what you said before is enough, do not call it. Do not guess or add visual details you cannot see now; do not ask the user to upload images again, and do not read the files of omitted images with other tools. Images the user newly asks you to look at are not affected: look at them as usual.',
      'An image you get with cam_view_image is included only in this turn; from the next turn on it is a placeholder again. Call the tool again if you need it later. An image marked "included" or "fetched original" is in front of you now: when asked about it, look at it and answer from it, and do not say you cannot see it.'
    ].join(`
`),
    copy: (id) => `[Original of ${id}: fetched by the model with cam_view_image, included only in that turn, now omitted]`,
    toolNote: "The same holds for images in tool results: the tool call returned the original image at the time and you saw it; a placeholder inside a tool result was put there later, it is not what the tool returned.",
    here: (list) => `Context management note: in the message above, ${list} were original images at the time, and you looked at them then; what you said about them and the judgments you based on it remain valid, so do not take them back or call them guesses or made up. The placeholder text there was put in only for this request; it is not what was there at the time. You cannot see them now: if asked, say so truthfully (the user left them out), and do not add details you did not mention before. When a question can only be answered by looking at one of them, do not just say you cannot answer; write a line "need IMG-xxx" in your reply (with its number; list each one needed): that line is how the user learns which image to check again, and once they do, the original comes back in its place and you can answer from it.`,
    hereAuto: (list) => `Context management note: in the message above, ${list} were original images at the time, and you looked at them then; what you said about them and the judgments you based on it remain valid, so do not take them back or call them guesses or made up. The placeholder text there was put in only for this request (automatic image selection); it is not what was there at the time. When what you said before is not enough, fetch the original with cam_view_image; do not add details you did not mention before.`,
    listItem: (id, name, kind) => `${id} (${[name, kind].filter(Boolean).join(", ")})`,
    compacted: (count, range, missing2, auto) => [
      `${missing2 === 0 ? "Context management note (from the context asset manager the user installed): " : "Context management note: "}in the message above, the conversation before the summary had ${count} images (${range}). Compacting the conversation took them out of context; this tool put them back right after the summary: the ones the user ${auto ? "pinned" : "checked to send"} are marked "[Image IMG-xxx included\u2026]" with the original image right after it. They are in front of you now: when asked about one, look at it and answer from it, and do not say you cannot see it.${missing2 === 0 ? ` This holds even for an image omitted before${auto ? "" : " or one you asked for"}: an image the user ${auto ? "pins" : "checks again"} comes back there, not in the user's new message, so do not ask for it to be attached again.` : ""} This tool rebuilds this part for every request: in the requests where an image was left out, it was not here; it shows up before your earlier replies now only because it was put back for this request. So if you said before that you could not see an image, that was true then, not a mistake; do not correct it.`,
      ...missing2 === 0 ? [] : [
        `${missing2 < count ? "The other" : "These"} ${missing2} are not included as originals this time (${auto ? "automatic image selection is on, so images from earlier turns are left out by default" : "the user unchecked them"}, to save context): they are in the list after the summary, one line each, with the id, name, and the features and ratings you noted; the list was put there only for this request. You saw their originals: in the conversation before the compaction, and some also after it. What you said about them and the judgments you based on it, in the summary or in your later replies, were made looking at the original images and remain valid; do not take them back or call them guesses or made up. ${auto ? "You cannot see them now, so do not add details you did not mention before." : "You cannot see them now: if asked, say so truthfully (the user left them out), and do not add details you did not mention before."}`,
        auto ? "When what you said before is not enough, call the cam_view_image tool with the id to fetch the original; do not ask the user to upload it again." : 'When a question can only be answered by looking at one of them, do not just say you cannot answer; write a line "need IMG-xxx" in your reply (with its number; list each one needed): that line is how the user learns which image to check again, and once they do, the original comes back in its place and you can answer from it. Do not ask the user to upload or provide it again.'
      ]
    ].join(`
`),
    compactHeader: (count) => `[Images from before the compaction, the ${count} not included as originals this time: id | name | source | turn | features and ratings]`,
    codexCompacted: (count, resent, auto) => [
      `Context management note (from the context asset manager the user installed): this task's conversation was compacted. The compaction did not keep ${count} images that tools viewed, generated or returned in earlier turns; this tool put them back here.`,
      resent ? `Of them, the ${resent} the user ${auto ? "pinned" : "checked to send"} follow with their originals, each marked "[Image IMG-xxx included\u2026]": they are in front of you now; when asked about one, look at it and answer from it, and do not say you cannot see it.` : null,
      count > resent ? `${resent ? "The other" : "These"} ${count - resent} are not included as originals this time (${auto ? "automatic image selection is on, so images from earlier turns are left out by default" : "the user unchecked them"}, to save context): they are in the list below, one line each, with the id, name, and the features and ratings you noted.` : null,
      "These images really existed in the turn where they appeared, and you looked at them then; what you said about them, and the judgments you based on it, were made looking at the original images and remain valid; do not take them back or call them guesses or made up. Do not add details you did not mention before about images you cannot see now.",
      count > resent ? auto ? "When an answer needs an image from the list and what you said about it before is not enough, call the cam_view_image tool with its id (several ids at once if you need several); the original comes back in that tool result. Do not ask the user to upload images again, and do not read the files of the listed images with other tools. Images the user newly asks you to look at are not affected: look at them as usual." : 'When a question can only be answered by looking at an image from the list, write a line "need IMG-xxx" in your reply (with its number; list each one needed): once the user checks it again, the original comes back here. Do not ask the user to upload it again.' : null
    ].filter((line) => line !== null).join(`
`),
    fetch: {
      title: "View omitted images",
      description: 'View the originals of one or more omitted images in this task. Omitted images appear in the conversation as "[Image IMG-xxx omitted\u2026]". Call it only when an answer needs to look at an image and what you said about it before is not enough; the originals are included only in this turn.',
      ids: 'Ids of the images to view, e.g. ["IMG-004"]; pass several at once if you need several.',
      missing: (id) => `This task has no ${id}.`,
      unavailable: (id) => `The original of ${id} could not be read.`,
      off: 'Automatic image selection is off in this task: omitted images come back only when the user checks them. If you need one, write "need IMG-xxx" in your reply.'
    },
    featureNote: [
      'Feature line note (from the context asset manager the user installed): every image in this task has an ID, written in the "[Image IMG-xxx \u2026]" line before it. The user installed this tool so that you can still tell the images apart later, also after the conversation is compacted, and remember what the user said about each. So begin the last reply of every turn (not what you say between tool calls) with one feature line for each image that is new in this turn, then a blank line, then your reply, in this form:',
      "[//]: # (cam IMG-015 category: name | characters in the picture | visible features)",
      "- Use only these five categories: character, place, screen, document, other. The name says which character, place or screen the image belongs to; leave out the middle part when no character is in the picture. The visible features are shot size, subject, angle, light, colors, composition. About 20 words at most for the whole line. For example:",
      "  [//]: # (cam IMG-015 place: rainy street | Lin Xia, ginger cat | medium shot, red umbrella, neon reflections)",
      "  [//]: # (cam IMG-016 character: ginger cat | three views, white background)",
      "  [//]: # (cam IMG-017 screen: Amazon \xB7 checkout | dialog open, address empty)",
      "  [//]: # (cam IMG-018 document: lease p. 3 | scanned, red stamp)",
      "  [//]: # (cam IMG-019 other: palette | five colors, cool blue)",
      `- character: something that keeps coming back and must look the same each time: a person, an animal, a robot, a creature, a mascot, or the product in a product film. Use the name the user gave it; without one, name it by its looks, such as "ginger cat" or "red robot". A character's design images (face close-ups, turnarounds, full body) get the category character.`,
      `- place: a location in the story. The name says where the picture is set, specific enough to tell it apart, such as "study", "outside the caf\xE9" or "subway platform"; for a close-up that doesn't show it, write what you know. No scene numbers, versions or what the image is for (first frame, sketch, check); time of day and weather go in the features.`,
      `- screen: what a computer, phone or browser shows: screenshots of using it, web pages, apps, design mockups. The name is "app or site \xB7 page", such as "Amazon \xB7 checkout" or "Settings \xB7 Network"; the site's name, not its address.`,
      '- document: PDF pages, scans, slides, drawings, tables. The name is the file or document, then the page, such as "lease p. 3".',
      '- other: storyboards and contact sheets, palettes, mood boards, charts, a single object on its own, and the like. The name says what it is, such as "storyboard" or "palette".',
      "- Characters in the picture: the names of the characters it shows, separated by commas; only characters that keep coming back, no passers-by.",
      "- For a character, place or screen you named before, reuse that name.",
      '- Several screenshots in a row of the same screen with only small changes may share one line, with the IDs as a range, for example "[//]: # (cam IMG-020~IMG-034 screen: Amazon \xB7 checkout | filling in the address step by step)". Only screenshots; keyframes and video frames still get a line each.',
      '- Only what can be seen; no judgments such as "beautiful" or "looks like someone". One line per image, written once and never changed. Write one for the images the user uploaded, the ones you generated or viewed, and those in tool results; not for images you fetched with cam_view_image or images without an ID.',
      '- An image marked "[Image IMG-xxx included, no feature line yet\u2026]" is from an earlier turn that ended without its line (for example, the turn was interrupted); it is included once more in this turn: write its line too.',
      '- If a feature line you wrote turns out wrong (for example, the user points it out), write the whole line again in the same form, starting with "corrected:", for example "[//]: # (cam IMG-005 corrected: character: Lin Xia | front close-up, scar on the left eyebrow)"; it replaces the old one.',
      `- When the user rates an image, even turns later, first make sure which one it is, then note the user's own words in a line of about 8 words at most, for example "[//]: # (cam IMG-003 rated: too dark)". The rating is the user's own view: note it even if you see it differently. If you are not sure which image it is, do not note it; you may ask the user which one they mean, without mentioning the noting. When the user only rates images and asks for nothing, a short reply to what they said is enough; do not explain what you noted or which image you matched it to.`,
      `- Put these lines before your reply with a blank line after them, one image per line (except a run of screenshots sharing one), and no parentheses inside them. In a turn with no new image and no rating, write none of these lines. These lines are for this tool only; the user does not see them on screen. Answer as usual and do not mention these lines; when the user rates an image, do not acknowledge the noting either, such as "noted", "I'll keep that in mind" or "I'll refer to this later".`,
      '- Images left out later carry your feature line and the ratings you noted in their placeholders, also after a compaction. Check them when you pick an image; when unsure, get the original back first (the "Context management note" says how) or ask the user which one.'
    ].join(`
`),
    notes: (line, ratings) => [
      line ? `Features: ${line}` : null,
      ratings.length ? `rated: ${ratings.map((rating) => `"${rating.text}"${rating.turn !== null ? ` (turn ${rating.turn})` : ""}`).join(", ")}` : null
    ].filter((part) => part !== null).join("; "),
    claudeFetch: {
      description: 'View the originals of omitted images in this task, or pages of an omitted PDF. Omitted images appear in the conversation as "[Image IMG-xxx omitted\u2026]", PDFs as "[PDF PDF-xxx omitted\u2026]". Call it only when an answer needs to look at one and what you said about it before is not enough. Images you fetch are included only in this turn; PDF pages you fetch stay in the conversation, so you need not fetch them again.',
      ids: 'Ids to view, e.g. ["IMG-004"] or ["PDF-001"]; pass several at once if you need several.',
      pages: 'PDFs only: the pages to view, e.g. "3", "2-4" or "1,5"; leave it out for the whole file. Fetch only the pages you need.',
      pdfUnavailable: (id) => `The file of ${id} could not be read.`
    },
    pdf: {
      unnamed: "unnamed",
      pages: (count) => `${count} ${count === 1 ? "page" : "pages"}`,
      kind: (pages, textPages) => textPages >= pages ? "text" : textPages === 0 ? "scanned, page images only" : `${textPages} with text, the rest scanned`,
      turn: (n) => `read in turn ${n}`,
      heading: (id, fields) => `[PDF ${id} omitted | ${fields.join(" | ")}]`,
      said: (start) => `How your answer after reading it began: "${start}"`,
      ask: (id) => `To look at it again, call cam_view_image with ids ["${id}"] and pages, e.g. "3" or "2-4"; fetch only the pages you need.`,
      listItem: (id, name) => `${id} (${name})`,
      listSeparator: ", ",
      fullNote: `Context management note (from the context asset manager the user installed): to save context, PDFs read in earlier turns are no longer sent again with every request; where they were in the conversation (in Read's tool results) there is now placeholder text such as "[PDF PDF-xxx omitted\u2026]". This tool put those placeholders in for this request; they are not what Read returned at the time: Read returned the whole PDF then, and you read it. What you said about them, your summaries, and the judgments you based on them were made looking at the original files and remain valid. Do not treat your earlier answers as unfounded, guesses or made up because you cannot see the files now, and do not take them back, correct them or apologize. When what you said before is not enough, call the cam_view_image tool with the PDF's id in ids and the pages you need in pages (e.g. "3" or "2-4"; leave it out for the whole file): those pages come back in that tool result and stay there, so you need not fetch them again. That takes less context than reading the whole file again with Read. Do not guess or add content you cannot see now.`,
      here: (list) => `Context management note: in the message above, ${list} had the full content at the time, and you looked at it then; the placeholder text there was put in only for this request, it is not what the tool returned at the time. What you said and judged from it remains valid; do not take it back or correct it.`,
      marker: (id, name, pages) => `[PDF ${id} fetched pages | ${name} | ${pages ? `pages ${pages}` : "whole file"}]`,
      some: (pages, total) => `pages ${pages}${total ? ` of ${total}` : ""} of the file, in this order in the PDF below`,
      whole: (total) => total ? `all ${total} pages` : "the whole file",
      rest: (turn) => `you read the other pages in full in turn ${turn}; what you said about them stands`,
      fetched: (id, fields) => `[PDF ${id} fetched pages | ${fields.join(" | ")}]`,
      rangeSeparator: ", "
    }
  }
};
var OMISSION_NOTE = WORDS.zh.note;
var omissionNote = (lang) => WORDS[lang].note;
function heading(words, image, state) {
  const fields = [image.name ?? words.unnamed, words.kind[image.kind]];
  if (image.turn !== null)
    fields.push(image.now ? words.thisTurn : words.turn(image.turn));
  if (image.width && image.height)
    fields.push(`${image.width}\xD7${image.height}`);
  return words.heading(image.id, image.label, state, fields);
}
var CLIP_AT = /[\uFF0C\u3002\uFF1B\u3001\uFF01\uFF1F,.;!?\uFF5C|\uFF1A:\s]/u;
var WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFFEF]/u;
var CAPS = { line: 40, rating: 30, said: 50 };
function clip(text, max) {
  const chars = [...text.trim()];
  let width = 0;
  const end = chars.findIndex((char) => (width += WIDE.test(char) ? 10 : 3) > max * 10);
  if (end < 0)
    return chars.join("");
  let cut = end;
  for (let i = end - 1;i > 0; i--)
    if (CLIP_AT.test(chars[i])) {
      cut = i;
      break;
    }
  return `${chars.slice(0, cut).join("").trimEnd()}\u2026`;
}
function notesLine(words, image) {
  const { line = null, ratings = [] } = image.notes ?? {};
  if (!line && !ratings.length)
    return null;
  return words.notes(line ? clip(line, CAPS.line) : null, ratings.slice(-3).map((rating) => ({ ...rating, text: clip(rating.text, CAPS.rating) })));
}
function plainPlaceholder(image, lang = "zh") {
  const words = WORDS[lang];
  return [heading(words, image, words.omitted), notesLine(words, image), words.plain(image.id)].filter((line) => line !== null).join(`
`);
}
function duplicatePlaceholder(image, same, lang = "zh") {
  const words = WORDS[lang];
  const where = [same.name, same.turn !== null ? words.turn(same.turn) : words.thisTurn].filter(Boolean).join(words.separator);
  return `${heading(words, image, words.notRepeated)}
${words.duplicate(same.id, where)}`;
}
function includedLabel(image, lang = "zh") {
  return heading(WORDS[lang], image, image.awaiting ? WORDS[lang].includedAwaiting : WORDS[lang].included);
}
var autoNote = (lang) => WORDS[lang].autoNote;
var copyNote = (id, lang) => WORDS[lang].copy(id);
var newImageWord = (lang) => WORDS[lang].newImage;
function compactLine(image, lang = "zh", same = null) {
  const words = WORDS[lang];
  const fields = [image.id, image.name ?? "-", words.kindShort[image.kind], image.turn !== null ? words.turn(image.turn) : "-"];
  const { line = null, ratings = [] } = image.notes ?? {};
  if (same)
    fields.push(words.sameShort(same));
  else if (line)
    fields.push(clip(line, CAPS.line));
  if (ratings.length)
    fields.push(words.notes(null, ratings.slice(-3).map((rating) => ({ ...rating, text: clip(rating.text, CAPS.rating) }))));
  return fields.join(lang === "zh" ? "\uFF5C" : " | ");
}
function compactList(images, lang = "zh") {
  const sameAs = (image, at) => images.slice(0, at).find((other) => image.contentId !== undefined && other.contentId === image.contentId || image.pixelSha256 && other.pixelSha256 === image.pixelSha256)?.id ?? null;
  return [WORDS[lang].compactHeader(images.length), ...images.map((image, at) => compactLine(image, lang, sameAs(image, at)))].join(`
`);
}
var codexCompactedNote = (count, resent, auto, lang) => WORDS[lang].codexCompacted(count, resent, auto);
function autoPlaceholder(image, lang = "zh") {
  const words = WORDS[lang];
  return [heading(words, image, words.omitted), notesLine(words, image), words.autoPlain(image.id)].filter((line) => line !== null).join(`
`);
}
var featureNote = (lang) => WORDS[lang].featureNote;
function fetchedLabel(image, lang = "zh") {
  return heading(WORDS[lang], { ...image, label: null }, FETCHED_STATE[lang]);
}

// ../cam-code/plugin/src/core/plan.ts
function planRewrite(slots, describe, leaveOut, pixelHash, options = {}) {
  const { lang = "zh", copies = new Map, auto, features = false, fetched = () => false, late = () => false } = options;
  const report = { images: slots.length, replaced: [], locked: [], sentContentIds: [], copies: [] };
  const copied = slots.filter((slot) => slot.key !== null && copies.has(slot.key) && slot.replaceable);
  const drop = slots.filter((slot) => slot.key !== null && !copies.has(slot.key) && leaveOut.has(slot.key) && slot.replaceable && describe(slot));
  for (const slot of slots)
    if (slot.key !== null && leaveOut.has(slot.key) && !slot.replaceable)
      report.locked.push(describe(slot)?.id ?? slot.key);
  const sent = slots.filter((slot) => !drop.includes(slot) && !copied.includes(slot));
  report.sentContentIds = sent.map((slot) => slot.contentId);
  const unknown = slots.flatMap((slot, at) => !copied.includes(slot) && !fetched(slot) && !describe(slot) ? [at] : []);
  if (unknown.length)
    report.unknown = unknown.length;
  const lateSlots = unknown.filter((at) => late(slots[at]));
  if (lateSlots.length) {
    report.late = lateSlots.length;
    report.lateContent = lateSlots.map((at) => slots[at].contentId);
  }
  const firstSlot = features ? slots.find((slot) => describe(slot)) : undefined;
  const first = firstSlot ? slots.indexOf(firstSlot) : null;
  const plan = { report, changed: false, actions: [], plain: [], first, unknown };
  if (!drop.length && !copied.length && first === null)
    return plan;
  plan.changed = true;
  const earlier = (slot) => {
    const turn = describe(slot)?.turn;
    return auto !== undefined && turn !== null && turn !== undefined && turn < auto.currentTurn;
  };
  const lasting = auto ? sent.filter(earlier) : sent;
  const same = (a, b) => {
    if (a.contentId === b.contentId)
      return true;
    if (a.width !== b.width || a.height !== b.height)
      return false;
    const pixels = pixelHash(a);
    return pixels !== null && pixels === pixelHash(b);
  };
  for (const slot of drop) {
    const own = describe(slot);
    const image = auto && own.turn === auto.currentTurn ? { ...own, now: true } : own;
    const copy = lasting.find((other) => same(other, slot));
    const copyImage = copy ? describe(copy) ?? { id: newImageWord(lang), name: copy.name, label: copy.label, kind: copy.kind, turn: null, width: copy.width, height: copy.height } : null;
    const text = copyImage ? duplicatePlaceholder(image, copyImage, lang) : auto ? autoPlaceholder(image, lang) : plainPlaceholder(image, lang);
    if (!copyImage)
      plan.plain.push({ slot: slots.indexOf(slot), image });
    report.replaced.push({ id: image.id, key: slot.key, kind: image.kind, mode: copyImage ? "duplicate" : "plain", sameAs: copyImage?.id ?? null, base64Chars: slot.base64Chars });
    plan.actions.push({ slot: slots.indexOf(slot), what: "placeholder", text });
  }
  for (const slot of copied) {
    plan.actions.push({ slot: slots.indexOf(slot), what: "copy", text: copyNote(copies.get(slot.key), lang) });
    report.copies.push(copies.get(slot.key));
  }
  for (const slot of features ? sent : lasting) {
    const image = slot.replaceable ? describe(slot) : undefined;
    if (!image)
      continue;
    plan.actions.push({ slot: slots.indexOf(slot), what: "label", text: includedLabel(image, lang) });
    report.labeled = (report.labeled ?? 0) + 1;
  }
  return plan;
}

// ../cam-code/plugin/src/adapters/protocols/openai-responses/rewrite.ts
function addCodexCompacted(items, listed, resend, options = {}) {
  const { lang = "zh", auto = false } = options;
  let at = -1;
  items.forEach((item, position) => {
    if (item?.type === "compaction")
      at = position;
  });
  if (at < 0 || !listed.length)
    return { items, at: null };
  const sent = new Set(resend.map(({ image }) => image.id));
  const missing2 = listed.filter((image) => !sent.has(image.id));
  const text = [codexCompactedNote(listed.length, resend.length, auto, lang), ...missing2.length ? ["", compactList(missing2, lang)] : []].join(`
`);
  const added = [{ type: "message", role: "developer", content: [{ type: "input_text", text }] }];
  if (resend.length)
    added.push({ type: "message", role: "user", content: resend.flatMap(({ image, url }) => [{ type: "input_text", text: includedLabel(image, lang) }, { type: "input_image", image_url: url }]) });
  return { items: [...items.slice(0, at + 1), ...added, ...items.slice(at + 1)], at };
}
function rewriteItems(items, describe, unchecked, pixelHash, options = "zh") {
  const { lang = "zh", copies = new Map, auto, features = false, allowRef = false } = typeof options === "string" ? { lang: options } : options;
  const refs = findImages(items, allowRef);
  const plan = planRewrite(refs, describe, unchecked, pixelHash, { lang, copies, auto, features, fetched: (ref) => !!ref.fetchedId });
  if (!plan.changed)
    return { items, report: plan.report };
  const edits = new Map;
  const edit = (item, at, remove, text) => edits.set(item, [...edits.get(item) ?? [], { at, remove, text }]);
  for (const { slot, what, text } of plan.actions) {
    const ref = refs[slot];
    if (what === "placeholder") {
      const at = ref.openTag ?? ref.part;
      edit(ref.item, at, (ref.closeTag ?? ref.part) - at + 1, text);
    } else if (what === "copy")
      edit(ref.item, ref.part, 1, text);
    else
      edit(ref.item, ref.openTag ?? ref.part, 0, text);
  }
  const next = items.map((item, index) => {
    const list = edits.get(index);
    if (!list)
      return item;
    const field = item.type === "message" ? "content" : "output";
    const parts2 = [...item[field]];
    for (const { at, remove, text } of list.sort((a, b) => b.at - a.at))
      parts2.splice(at, remove, { type: "input_text", text });
    return { ...item, [field]: parts2 };
  });
  const turnStart = (from) => {
    let at = from;
    while (at > 0 && !(next[at].type === "message" && next[at].role === "user"))
      at--;
    return at;
  };
  const developer = (text) => ({ type: "message", role: "developer", content: [{ type: "input_text", text }] });
  const { report } = plan;
  const noteAt = plan.plain.length ? turnStart(refs[plan.plain[0].slot].item) : null;
  const featureAt = plan.first !== null ? turnStart(refs[plan.first].item) : null;
  if (noteAt !== null)
    next.splice(noteAt, 0, developer(auto ? autoNote(lang) : omissionNote(lang)));
  if (featureAt !== null) {
    next.splice(featureAt, 0, developer(featureNote(lang)));
    report.featureAt = featureAt;
  }
  if (noteAt !== null)
    report.noteAt = noteAt + (featureAt !== null ? 1 : 0);
  return { items: next, report };
}

// ../cam-code/plugin/src/core/session.ts
function awaitingLine(index, image, current) {
  if (image.turn === null || image.turn >= current || index.notes.get(image.id)?.line || !index.interrupted?.has(image.turn))
    return false;
  for (let turn = image.turn + 1;turn < current; turn++)
    if (!index.interrupted.has(turn) && !index.skipped?.has(turn))
      return false;
  return true;
}
function earlierCopies(index, current) {
  return new Map([...index.copies.values()].filter((copy) => copy.turn === null || copy.turn < current).map((copy) => [copy.key, copy.of]));
}
function missedLine(index, image, current, missed) {
  return image.turn !== null && image.turn === current - 1 && !index.notes.get(image.id)?.line && missed.has(image.contentId);
}
var AWAITING_MAX = 5;
var KEEP_IN_TURN = 5;
var BATCH_IN_TURN = 10;
function inTurnOut(index, current, pinned) {
  const returned = index.images.filter((image) => image.turn === current && image.kind === "tool" && image.replaceable && !pinned[image.key]);
  const older = returned.length - KEEP_IN_TURN;
  const out = older >= BATCH_IN_TURN ? Math.floor(older / BATCH_IN_TURN) * BATCH_IN_TURN : 0;
  return returned.slice(0, out).map((image) => image.key);
}
function autoChoice(index, current, pinned, features, missed = new Set) {
  const waiting = features ? index.images.filter((image) => awaitingLine(index, image, current) || missedLine(index, image, current, missed)) : [];
  const awaiting = new Set(waiting.slice(-AWAITING_MAX).map((image) => image.key));
  const leaveOut = new Set(index.images.filter((image) => image.replaceable && image.turn !== null && image.turn < current && !pinned[image.key] && !awaiting.has(image.key)).map((image) => image.key));
  for (const key of inTurnOut(index, current, pinned))
    leaveOut.add(key);
  return { leaveOut, awaiting };
}

// ../cam-code/plugin/src/adapters/codex/engine.ts
function currentTurnOf(index, turnId) {
  if (!turnId)
    return index.turns;
  return index.turnNumbers.get(turnId) ?? index.turns + 1;
}
function shownNotes(index, image) {
  if (index.compaction && image.item < index.compaction.before)
    return index.compaction.notes.get(image.id);
  return notesBy(index.notes.get(image.id), image.turn);
}
function rewriteCodexInput({ json, text }, threadId, sessionsDir, dir, turnId, forkedFrom, prepared) {
  if (!Array.isArray(json.input))
    return { changed: false, report: { skipped: "no input array" } };
  if (hasUnsafeInteger(text))
    return { changed: false, report: { skipped: "integer beyond 2^53 would change when re-serialized" } };
  const origin = sideChatOrigin(threadId, forkedFrom, sessionsDir);
  const side = origin ? sideChatSelection(origin, sessionsDir, dir) : null;
  let index;
  try {
    index = prepared ?? loadThreadIndex(sessionsDir, origin ?? threadId);
  } catch (error) {
    return { changed: false, report: { skipped: `thread index: ${String(error)}` } };
  }
  const selection = side ?? effectiveSelection(threadId, sessionsDir, dir);
  const features = !origin && writesNotes(sessionsDir, threadId);
  const current = side ? index.turns + 1 : currentTurnOf(index, turnId);
  const copies = earlierCopies(index, current);
  const chosen = selection.auto ? autoChoice(index, current, selection.pinned ?? {}, features) : null;
  const leaveOut = chosen?.leaveOut ?? new Set(Object.keys(selection.unchecked));
  const awaiting = chosen?.awaiting ?? new Set;
  const describe = (ref) => {
    const known = index.byKey.get(ref.key);
    const notes = known ? shownNotes(index, known) : undefined;
    if (known)
      return { ...known, ...notes ? { notes } : {}, ...awaiting.has(known.key) ? { awaiting: true } : {} };
    const stored = selection.unchecked[ref.key];
    return stored ? { id: stored.id, name: ref.name, label: ref.label, kind: ref.kind, turn: null, width: ref.width, height: ref.height } : undefined;
  };
  const pixels = (ref) => {
    const known = index.byKey.get(ref.key);
    return known?.contentId === ref.contentId ? known.pixelSha256 : pixelHashOf(json.input, ref);
  };
  const rewritten = rewriteItems(json.input, describe, leaveOut, pixels, { lang: currentLang2(), copies, features, ...selection.auto ? { auto: { currentTurn: current } } : {} });
  const { report } = rewritten;
  let items = rewritten.items;
  let compacted = null;
  const dropped = features ? index.images.filter((image) => image.compacted) : [];
  if (dropped.length) {
    const inRequest = new Set(findImages(json.input).map((ref) => ref.key));
    const listed = dropped.filter((image) => !inRequest.has(image.key) && !copies.has(image.key)).map((image) => describe(image)).filter(Boolean);
    const resend = dropped.filter((image) => !inRequest.has(image.key) && !leaveOut.has(image.key) && !copies.has(image.key)).flatMap((image) => {
      const data = index.items ? imageData(index.items, image) : null;
      return data ? [{ image: describe(image), url: `data:${image.mime ?? "image/png"};base64,${data}` }] : [];
    });
    const added = addCodexCompacted(items, listed, resend, { lang: currentLang2(), auto: !!selection.auto });
    if (added.at !== null) {
      items = added.items;
      compacted = { at: added.at, listed: listed.length, resent: resend.map(({ image }) => image.id) };
    }
  }
  const summary = {
    images: report.images,
    replaced: report.replaced.map(({ key: _key, ...rest }) => rest),
    locked: report.locked,
    sentImageHashes: report.sentContentIds.map((id) => id.slice(0, 16)),
    ...selection.auto ? { auto: true } : {},
    ...report.copies.length ? { copies: report.copies } : {},
    ...origin ? { sideChatOf: origin } : {},
    ...report.featureAt !== undefined ? { featureAt: report.featureAt, labeled: report.labeled ?? 0 } : {},
    ...report.unknown ? { unknown: report.unknown } : {},
    ...compacted ? { compacted } : {}
  };
  const changed = !!(report.replaced.length || report.copies.length || report.featureAt !== undefined || compacted);
  if (changed)
    json.input = items;
  return { changed, report: summary };
}
// ../cam-code/plugin/src/core/thumbnail.ts
var cache3 = new LruCache(4096, (url) => (url?.length ?? 0) * 2);

// ../cam-code/plugin/src/panel/panel-state.ts
var MARKS = "[\u201C\u201D\"'\u2018\u2019\u300C\u300D*_`]*";
var NOTE = "(?:\\s*[\uFF08(][^()\uFF08\uFF09]{0,40}[)\uFF09])?";
var item = (separators) => `(?:\\s*${MARKS}\\s*IMG-\\d{3,}\\s*${MARKS}${NOTE}\\s*(?:${separators})?)`;
var ZH_LIST = `(${item("[\u3001\uFF0C,/]|\u4EE5\u53CA|\u548C|\u4E0E|\u53CA|\u6216\u8005|\u6216")}+)`;
var EN_LIST = `(${item(",|and|or")}+)`;
var ZH_ASK = "(?:\u91CD\u65B0)?(?:\u52FE\u9009|\u9644\u4E0A|\u9644\u52A0|\u4E0A\u4F20|\u53D1\u9001|\u63D0\u4F9B)";
var EN_ASK = "needs?|restore|re-?enable|re-?check|re-?select|re-?attach|attach|re-?add|add back|re-?send|send|re-?share|share|re-?upload|upload|provide|re-?include|include";
var ASKED = [
  new RegExp(`(?:\u9700\u8981|(?<!\u53D6\u6D88|\u5DF2|\u5DF2\u7ECF|\u6CA1|\u6CA1\u6709|\u672A)${ZH_ASK})${ZH_LIST}`, "g"),
  new RegExp(`\\b(?:${EN_ASK})(?:\\s+(?:me|us))?${EN_LIST}`, "gi"),
  new RegExp(`\\bcheck${EN_LIST}\\s*(?:back|again)\\b`, "gi")
];
function changedSelection(threadId, index, selection, change) {
  const now = new Date().toISOString();
  let next = { ...selection, threadId };
  if (typeof change.auto === "boolean" && change.auto !== !!selection.auto)
    next = { ...next, auto: change.auto, autoAt: now, autoSince: selection.autoSince ?? now };
  const pins = change.mode === "auto";
  const marks = pins ? { ...next.pinned ?? {} } : change.checkAll ? {} : { ...next.unchecked };
  const byId = new Map(index.images.map((image) => [image.id, image]));
  const imageOf = (id) => {
    const image = byId.get(id);
    if (!image)
      throw new Error(`${id} is not an image of this thread`);
    return image;
  };
  for (const id of change.uncheck ?? []) {
    const image = imageOf(id);
    if (!image.replaceable)
      throw new Error(`${id} cannot be unchecked (hosted image generation result)`);
    if (pins)
      delete marks[image.key];
    else
      marks[image.key] = { id, at: now };
  }
  for (const id of change.check ?? []) {
    const image = imageOf(id);
    if (pins)
      marks[image.key] = { id, at: now };
    else
      delete marks[image.key];
  }
  return pins ? { ...next, pinned: marks } : { ...next, unchecked: marks };
}
export {
  writeSelection,
  sideChatOrigin,
  rewriteCodexInput,
  recentFolders,
  readSelection,
  loadThreadIndex,
  imageData,
  hasRollout,
  findImages,
  fetchedLabel,
  effectiveSelection,
  changedSelection,
  THREAD_ID
};
