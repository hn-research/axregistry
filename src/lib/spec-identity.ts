/**
 * Map a parsed MCP client config entry to a canonical catalog id (§11.1).
 *
 * This is where the non-npm identity kinds light up: consumer configs launch
 * servers via npx, uvx, docker, python -m, or a remote url — not just npm.
 *   npx <pkg> / npm exec        → npm:<pkg>
 *   uvx <pkg> / uv tool run     → pypi:<pkg>
 *   pipx run <pkg>              → pypi:<pkg>
 *   python -m <module>          → pypi:<module>   (best-effort)
 *   docker|podman run <image>   → oci:<image>
 *   url (http/sse)              → remote:<origin>
 *   anything else               → cmd:sha256(…)   (privacy-safe last resort)
 */

import {
  cmdId,
  npmId,
  ociId,
  pypiId,
  remoteId,
  type CanonicalId,
} from "./identity";
import type { McpSpec } from "./mcp-config";

const basename = (s: string): string => s.replace(/^.*[/\\]/, "");

/** Strip a trailing @version (preserving scoped @scope/name). */
function stripVersion(pkg: string): string {
  if (pkg.startsWith("@")) {
    const at = pkg.indexOf("@", 1);
    return at > 0 ? pkg.slice(0, at) : pkg;
  }
  const at = pkg.indexOf("@");
  return at > 0 ? pkg.slice(0, at) : pkg;
}

/** Only skip known options: an unknown option's operand could be a private path. */
function firstPositional(args: string[], launcher: "npm" | "python", from = 0): string | undefined {
  for (let i = from; i < args.length; i++) {
    const tok = args[i];
    if (tok === "--") return args[i + 1];
    if (!tok.startsWith("-")) return tok;
    if (launcher === "python" && tok === "--from") return args[i + 1];
    if (launcher === "python" && tok.startsWith("--from=")) return tok.slice("--from=".length);
    if (tok.includes("=")) continue;
    if (launcher === "npm" && (tok === "-y" || tok === "--yes")) continue;
    if (tok === (launcher === "python" ? "--directory" : "--userconfig")) {
      i++;
      continue;
    }
    return undefined;
  }
  return undefined;
}

// docker/podman flags that consume the following token.
const VALUED_FLAGS = new Set([
  "-e", "--env", "-v", "--volume", "-p", "--publish", "--name", "-w",
  "--workdir", "--network", "--mount", "--label", "-l", "--user", "-u",
  "--env-file", "--cidfile",
]);

function dockerImage(args: string[]): string | undefined {
  const runIdx = args.indexOf("run");
  let i = runIdx >= 0 ? runIdx + 1 : 0;
  while (i < args.length) {
    const tok = args[i];
    if (VALUED_FLAGS.has(tok)) {
      i += 2;
      continue;
    }
    if (tok === "--") return args[i + 1];
    if (tok === "--rm" || tok === "--interactive" || tok === "--tty" ||
        /^-[it]+$/.test(tok) || (tok.startsWith("--") && tok.includes("="))) {
      i += 1;
      continue;
    }
    if (tok.startsWith("-")) return undefined;
    return tok; // first positional after run = image
  }
  return undefined;
}

export function specToCanonicalId(spec: McpSpec): CanonicalId {
  // Remote transport → remote origin.
  if (spec.url) {
    return remoteId(spec.url) ?? fallbackCmd(spec);
  }

  const cmd = spec.command ? basename(spec.command) : "";
  const args = spec.args ?? [];

  if (cmd === "npx" || cmd === "npm") {
    const from = cmd === "npm" && args[0] === "exec" ? 1 : 0;
    const pkg = firstPositional(args, "npm", from);
    if (pkg) {
      const name = stripVersion(pkg);
      // npx also accepts local paths. Never publish those as catalog names.
      if (/^(?:@[\w.-]+\/)?[a-z0-9][\w.-]*$/i.test(name) && !/\.(?:tgz|tar(?:\.gz)?)$/i.test(name)) {
        return npmId(name);
      }
    }
  }

  let pythonPackage: string | undefined;
  if (cmd === "uvx") pythonPackage = firstPositional(args, "python");
  if (cmd === "uv" && args[0] === "tool" && args[1] === "run") pythonPackage = firstPositional(args, "python", 2);
  if (cmd === "pipx" && args[0] === "run") pythonPackage = firstPositional(args, "python", 1);
  if (cmd === "python" || cmd === "python3") {
    const mIdx = args.indexOf("-m");
    if (mIdx >= 0 && args[mIdx + 1]) {
      // top-level module → best-effort dist name
      pythonPackage = args[mIdx + 1].split(".")[0];
    }
  }
  if (pythonPackage) {
    const name = stripVersion(pythonPackage);
    if (/^[a-z0-9][\w.-]*$/i.test(name) && !/\.(?:py|pyw|whl|zip|tar\.gz)$/i.test(name)) {
      return pypiId(name);
    }
  }

  if (cmd === "docker" || cmd === "podman") {
    const image = dockerImage(args);
    // Podman can also run local image layouts and archives, e.g. dir:path.
    const local = /^(?:[./~]|[a-z]:\/|(?:dir|oci|oci-archive|docker-archive|containers-storage):)|\\/i;
    if (image && !local.test(image)) return ociId(image);
  }

  return fallbackCmd(spec);
}

function fallbackCmd(spec: McpSpec): CanonicalId {
  return cmdId(spec.command ?? spec.url ?? spec.name, spec.args ?? [], spec.envKeys);
}
