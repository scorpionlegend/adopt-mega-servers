// Stub of the site's /api/servers, with a status that can be flipped on demand.
import http from "node:http";
import fs from "node:fs";

const stateFile = process.argv[2];
const port = Number(process.argv[3] || 8801);

const read = () => (fs.existsSync(stateFile) ? fs.readFileSync(stateFile, "utf8").trim() : "OFFLINE");

http
  .createServer((req, res) => {
    const status = read();
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        servers: [
          {
            id: "srv-1",
            serverNumber: 1,
            status,
            host: { name: "scorpionlegend" },
            description: "Main grind server",
            robloxLink: "https://www.roblox.com/share?code=test&type=Server",
          },
          {
            id: "srv-2",
            serverNumber: 2,
            status: "OFFLINE",
            host: { name: "Giraffe0021" },
            description: "Second server",
            robloxLink: "https://www.roblox.com/share?code=test2&type=Server",
          },
        ],
      })
    );
  })
  .listen(port, "127.0.0.1", () => console.log("STUB READY on " + port));
