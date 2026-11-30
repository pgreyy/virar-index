import { config } from "dotenv";
import { resolve } from "node:path";

// .env lives at the repo root
config({ path: resolve(new URL(".", import.meta.url).pathname, "../../.env"), quiet: true });
