import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { Connect, Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "http";

// Reads the request body as a UTF-8 string, then echoes it back as JSON.
// The server is intentionally dumb: it doesn't inspect or transform the payload.
function echoMiddleware(): Plugin {
  return {
    name: "echo-middleware",
    configureServer(server) {
      server.middlewares.use(
        "/api/echo",
        (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
          if (req.method !== "POST") return next();

          const chunks: Buffer[] = [];
          req.on("data", (c: Buffer) => chunks.push(c));
          req.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            // Echo the body verbatim, wrapped in an envelope so the client can
            // also see what the server actually received on the wire.
            const body = JSON.stringify({ received: raw, bytes: raw.length });
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 200;
            res.end(body);
          });
          req.on("error", next);
        }
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), echoMiddleware()],
  server: { port: 5173 },
});
