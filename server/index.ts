import fs from "fs";
import path from "path";
import dotenv from "dotenv";
import express from "express";

function loadEnvFromServerDir(): void {
  const candidates = [
    path.join(__dirname, ".env"),
    path.join(__dirname, "..", ".env"),
    path.join(process.cwd(), "server", ".env"),
    path.join(process.cwd(), ".env"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      dotenv.config({ path: p });
      if (process.env.NODE_ENV !== "production") {
        console.log(`Loaded env from: ${p}`);
      }
      return;
    }
  }
  dotenv.config();
}

loadEnvFromServerDir();
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import tokenRoutes from "./routes/tokenRoutes";
import { registerClassroomSocket } from "./socket/classroomSocket";

const app = express();
const httpServer = createServer(app);

const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const io = new Server(httpServer, {
  cors: { origin: clientOrigin, methods: ["GET", "POST"] },
});

app.use(
  cors({
    origin: clientOrigin,
    credentials: true,
  })
);
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "agora-teaching-platform-demo" });
});

app.use("/", tokenRoutes);

registerClassroomSocket(io);

const PORT = Number(process.env.PORT) || 3001;
httpServer.listen(PORT, () => {
  console.log(`API + Socket.IO listening on http://localhost:${PORT}`);
  console.log(`CORS origin: ${clientOrigin}`);
});
