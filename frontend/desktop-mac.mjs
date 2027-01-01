import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { Aedes } from "aedes";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
if (args.some((arg) => !["--mqtt", "--debug"].includes(arg))) {
  throw new Error("macOS supports --mqtt and --debug only");
}
const exec = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), "mqdesk-mac-"));
const exe = join(dir, "MQDesk");
const debug = args.includes("--debug");
const mqtt = args.includes("--mqtt");
const shots = resolve("../build/screenshots");
let broker, server;
try {
  await mkdir(shots, { recursive: true });
  await exec("pnpm", ["run", "build"]);
  await exec("go", ["build", "-tags", "desktoptest", "-o", exe, "."], {
    cwd: "..",
  });
  if (mqtt) {
    broker = await Aedes.createBroker();
    server = createServer(broker.handle).listen(0, "127.0.0.1");
    await once(server, "listening");
  }
  for (const rate of mqtt || debug ? [""] : ["sample", "100", "1000"]) {
    console.log(`WKWebView ${rate || (mqtt ? "mqtt" : "debug")} ${shots}`);
    const { stdout } = await exec(exe, [], {
      timeout: debug ? 0 : 45000,
      killSignal: "SIGKILL",
      env: {
        ...process.env,
        MQDESK_BENCHMARK: rate,
        MQDESK_DATA_DIR: join(dir, rate || "data"),
        MQDESK_READY_FILE: "",
        MQDESK_TEST_PORT: String(server?.address().port ?? ""),
        MQDESK_TEST_SHOTS: shots,
        MQDESK_DEBUG: debug ? "1" : "",
      },
    });
    if (!debug && !stdout.includes("PASS WKWebView"))
      throw new Error("Window closed before checks completed");
  }
} finally {
  if (broker) await new Promise((resolve) => broker.close(resolve));
  server?.close();
  await rm(dir, { recursive: true, force: true });
}
