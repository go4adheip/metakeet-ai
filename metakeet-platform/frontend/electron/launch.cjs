const { spawn } = require("node:child_process");
const path = require("node:path");
const electronPath = require("electron");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (process.argv.includes("--dev") && !env.VITE_DEV_URL) {
  env.VITE_DEV_URL = "http://127.0.0.1:5174";
}

const child = spawn(electronPath, [path.join(__dirname, "main.cjs")], {
  stdio: "inherit",
  env,
});

child.on("exit", (code) => process.exit(code ?? 0));
