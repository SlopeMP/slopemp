import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("../dist/web/", import.meta.url);
const rootDir = resolve(fileURLToPath(root));
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Access-Control-Allow-Origin": "*",
};

const isInside = (directory: string, target: string): boolean => {
  const path = relative(directory, target);
  return path !== ".." && !path.startsWith("../") && !isAbsolute(path);
};

Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env["SLOPEMP_PORT"] ?? 4173),
  fetch: async (request: Request): Promise<Response> => {
    try {
      const { pathname, search } = new URL(request.url);
      if (pathname === "/slopemp") {
        return new Response(null, {
          status: 308,
          headers: { ...headers, Location: `/slopemp/${search}` },
        });
      }
      const prefix = "/slopemp/";
      const path = decodeURIComponent(
        pathname.startsWith(prefix) ? pathname.slice(prefix.length) : pathname.slice(1),
      );
      if (/^[a-z][a-z\d+.-]*:/iu.test(path) || path.includes("\0")) {
        return new Response("Not found", { status: 404, headers });
      }
      const target = resolve(rootDir, path === "" ? "index.html" : path);
      if (!isInside(rootDir, target)) {
        return new Response("Not found", { status: 404, headers });
      }
      const resolvedRoot = await realpath(rootDir);
      const resolvedTarget = await realpath(target);
      if (!isInside(resolvedRoot, resolvedTarget) || !(await stat(resolvedTarget)).isFile()) {
        return new Response("Not found", { status: 404, headers });
      }
      return new Response(Bun.file(resolvedTarget), { headers });
    } catch {
      return new Response("Not found", { status: 404, headers });
    }
  },
});
