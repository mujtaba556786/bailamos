const stub = (name) => new URL(`./stubs/${name}`, import.meta.url).href;
export async function resolve(specifier, context, nextResolve) {
  if (specifier === "cloudflare:workers") return { url: stub("cloudflare-workers.mjs"), shortCircuit: true };
  if (specifier === "cloudflare:sockets") return { url: stub("cloudflare-sockets.mjs"), shortCircuit: true };
  if (specifier === "next/server") return { url: stub("next-server.mjs"), shortCircuit: true };
  if (specifier === "./mail.ts" && /\/lib\/(reservation-mail|newsletter-send|newsletter)\.ts$/.test(context.parentURL || "")) return { url: stub("mail.mjs"), shortCircuit: true };
  // Vite resolves extensionless relative imports ("../lib/guest-info"); Node needs the .ts added.
  if (/^\.{1,2}\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    try { return await nextResolve(specifier, context); } catch { return nextResolve(`${specifier}.ts`, context); }
  }
  return nextResolve(specifier, context);
}
