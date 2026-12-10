// zod comes from the launcher, so the tool schemas this module builds are
// the same zod the MCP SDK (bundled in the launcher) understands.
import type { z as zodNamespace } from "zod";

declare global {
  var __wbZod: typeof zodNamespace;
}

export const z: typeof zodNamespace = globalThis.__wbZod;
