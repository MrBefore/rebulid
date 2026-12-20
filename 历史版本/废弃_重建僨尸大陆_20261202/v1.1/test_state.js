import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_DIR = "D:\\Work\\重建僨尸大陆\\v1.1";
const FILE = "game_v1.2.html";
const SERVE_PORT = 8002;
const URL = `http://127.0.0.1:${SERVE_PORT}/${FILE}`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0].replace("/", ""));
  const filePath = path.join(GAME_DIR, url);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.statusCode = 404; return res.end("not found"); }
    res.end(data);
  });
});

server.listen(SERVE_PORT, () => {
  console.log(`Server running at http://127.0.0.1:${SERVE_PORT}`);

  const chrome = spawn(CHROME, [
    "--remote-debugging-port=9335",
    `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "chrome-"))}`,
    "--window-size=1600,1000",
    "about:blank",
  ], { stdio: "ignore", detached: false });

  setTimeout(async () => {
    const res = await fetch("http://127.0.0.1:9335/json");
    const targets = await res.json();
    const page = targets.find(t => t.type === "page") || targets[0];
    console.log("Found page:", page.url);
    // Use native WebSocket (not ws module)
    const ws = new (globalThis.WebSocket || WebSocket)(page.webSocketDebuggerUrl);
    
    ws.onopen = () => {
      ws.send(JSON.stringify({ id: 1, method: "Page.navigate", params: { url: URL } }));
    };
    
    ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id === 1) {
        setTimeout(() => {
          ws.send(JSON.stringify({ id: 2, method: "Runtime.evaluate", params: { expression: "typeof window.state !== 'undefined'", returnByValue: true } }));
        }, 2000);
      }
      if (m.id === 2) {
        console.log("window.state exists:", m.result?.value);
        if (m.result?.value) {
          setTimeout(() => {
            ws.send(JSON.stringify({ id: 3, method: "Runtime.evaluate", params: { expression: "JSON.stringify({ hasInventory: Array.isArray(window.state.inventory), survivorsHaveEquipment: window.state.survivors.every(s => s.equipment), survivorCount: window.state.survivors.length, day: window.state.day })", returnByValue: true } }));
          }, 2000);
        }
      }
      if (m.id === 3) {
        console.log("Initial state:", m.result?.value);
        ws.close();
        chrome.kill();
        server.close();
        process.exit(0);
      }
    };
  }, 3000);
});