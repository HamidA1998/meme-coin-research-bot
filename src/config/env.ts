import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const loadedEnvFiles: string[] = [];

export function loadLocalEnvFiles(cwd = process.cwd()) {
  for (const filename of [".env", ".env.local"]) {
    const path = resolve(cwd, filename);
    if (!existsSync(path)) continue;
    const content = readFileSync(path, "utf8");
    for (const [key, value] of parseEnv(content)) {
      process.env[key] ??= value;
    }
    loadedEnvFiles.push(path);
  }
  return [...loadedEnvFiles];
}

export function getLoadedEnvFiles() {
  return [...loadedEnvFiles];
}

function parseEnv(content: string) {
  const entries: Array<[string, string]> = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    entries.push([key, unquote(rawValue ?? "")]);
  }
  return entries;
}

function unquote(value: string) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

loadLocalEnvFiles();
