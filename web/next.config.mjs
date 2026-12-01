import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** The API route imports the signal engine from ../engine, so the repo root is the tracing root. */
const nextConfig = {
  outputFileTracingRoot: path.resolve(here, ".."),
  experimental: { externalDir: true },
  // the docs pages read ../docs/*.md at render time
  outputFileTracingIncludes: { "/docs/[slug]": ["../docs/*.md"], "/whitepaper.pdf": ["../docs/*.pdf"], "/llms.txt": ["../llms.txt"], "/social-preview.png": ["../docs/assets/social-preview.png"] },
  webpack(config, { isServer, webpack }) {
    if (isServer) {
      // engine modules build path strings with new URL(".", import.meta.url); they are not asset imports
      config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, url: false } };
    }
    // optional x402 payment modules referenced by the Base Account connector's SDK; this app never loads them
    config.plugins.push(new webpack.IgnorePlugin({ resourceRegExp: /^@x402\// }));
    // engine sources import TypeScript files with .js specifiers (NodeNext style)
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    // packages imported from ../engine resolve from this app's node_modules (engine/node_modules is not installed on Vercel)
    config.resolve.modules = ["node_modules", path.resolve(here, "node_modules")];
    return config;
  },
};
export default nextConfig;
