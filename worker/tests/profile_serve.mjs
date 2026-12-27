import { boot } from "./profile_env.mjs";
import { writeFileSync } from "node:fs";
const tag = process.env.TAG || "new";
const cfg = tag === "base" ? { dir: "/workspace/the-commons/profile-work/base", port: 8862, insp: 9262, mockPort: 8898, adapterPort: 8890, rpcPort: 8888 } : { dir: "/workspace/the-commons/profile-work/new", port: 8861, insp: 9261, mockPort: 8897, adapterPort: 8899 };
const env = await boot({ ...cfg, state: "/tmp/pw-" + tag });
writeFileSync("/workspace/the-commons/profile-work/serve-" + tag + ".ready", JSON.stringify({ API: env.API, created: env.created, A: env.A.agent && env.A.agent.id, M: env.M.agent && env.M.agent.id, Mtoken: !!env.M.token, B: env.B.agent && env.B.agent.id, C: env.C.agent && env.C.agent.id }));
console.log("ready", tag, env.API, env.created);
process.on("SIGTERM", async () => { await env.stop(); process.exit(0); });
setInterval(() => {}, 1 << 30);
