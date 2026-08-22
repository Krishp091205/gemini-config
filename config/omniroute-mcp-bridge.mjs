// MCP stdio bridge for OmniRoute (ESM)
// Ensures stdout ONLY receives valid JSON-RPC payloads, while all logging, banners,
// and env output are redirected to stderr.

import { pathToFileURL } from "node:url";

const originalStdoutWrite = process.stdout.write.bind(process.stdout);
const originalStderrWrite = process.stderr.write.bind(process.stderr);

// Override console methods to write to stderr
console.log = (...args) => console.error(...args);
console.warn = (...args) => console.error(...args);
console.info = (...args) => console.error(...args);

// Filter process.stdout.write to ensure pure JSON-RPC on stdout
process.stdout.write = function (chunk, encoding, callback) {
  const str = typeof chunk === "string" ? chunk : chunk.toString(encoding || "utf8");
  const trimmed = str.trim();
  if (trimmed.startsWith("{")) {
    return originalStdoutWrite(chunk, encoding, callback);
  } else {
    return originalStderrWrite(chunk, encoding, callback);
  }
};

const mcpPath = "C:/Users/Krish/AppData/Roaming/npm/node_modules/omniroute/dist/open-sse/mcp-server/server.js";
const { startMcpStdio } = await import(pathToFileURL(mcpPath).href);
await startMcpStdio();
