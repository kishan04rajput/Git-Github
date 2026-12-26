import type { Repository } from "./types";

/** Tracked files are never ignored, exactly like in real Git. */
export function isIgnored(repository: Repository, path: string): boolean {
  if (path in repository.index) return false;
  return (repository.workingTree[".gitignore"] ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^[#!]/.test(line))
    .some((pattern) => toPathExpression(pattern).test(path));
}

function toPathExpression(pattern: string): RegExp {
  const isFolder = pattern.endsWith("/");
  const name = pattern.replace(/^\/|\/$/g, "");
  // A slash anywhere but at the end ties the pattern to the project's top folder.
  const isAnchored = pattern.replace(/\/$/, "").includes("/");
  const expression = name
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*+/g, "[^/]*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`${isAnchored ? "^" : "(^|/)"}${expression}${isFolder ? "/" : "(/|$)"}`);
}
