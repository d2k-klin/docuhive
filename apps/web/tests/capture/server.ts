import { once } from "node:events";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { test as base } from "@playwright/test";

type Intake = {
  upload: (request: Request) => Promise<Response>;
};

// WebKit bypasses page.route once the service worker controls the page.
// Serve synthetic API responses at the same origin even across offline reloads.
export const test = base.extend<{ intake: Intake }>({
  intake: async ({}, provide) => {
    await provide({
      upload: async () =>
        Response.json(
          { document_id: "synthetic", status: "staged" },
          { status: 202 },
        ),
    });
  },
  baseURL: async ({ intake, baseURL }, provide) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url!, baseURL);
      if (url.pathname.startsWith("/api/")) {
        let reply = new Response(null, { status: 404 });
        if (url.pathname === "/api/auth/me") {
          reply = Response.json({
            id: 1,
            username: "synthetic",
            role: "member",
          });
        } else if (url.pathname === "/api/upload" && req.method === "POST") {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk);
          reply = await intake.upload(
            new Request(url, {
              method: "POST",
              headers: { "content-type": req.headers["content-type"]! },
              body: new Uint8Array(Buffer.concat(chunks)),
            }),
          );
        }
        res.writeHead(reply.status, Object.fromEntries(reply.headers));
        res.end(await reply.text());
        return;
      }
      const upstream = request(
        baseURL!,
        {
          path: url.pathname + url.search,
          method: req.method,
          headers: req.headers,
        },
        (response) => {
          res.writeHead(response.statusCode!, response.headers);
          response.pipe(res);
        },
      );
      upstream.on("error", () => res.destroy());
      req.pipe(upstream);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await provide(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      );
    } finally {
      server.close();
      server.closeAllConnections();
    }
  },
});
