const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");

require("dotenv").config();

const connectDB = require("./src/config/db");
const { setIO } = require("./socket");
const { startRoomTickLoop } = require("./src/utils/roomTick");

const buildingRoutes = require("./src/routes/buildingRoutes");
const floorRoutes = require("./src/routes/floorRoutes");
const roomRoutes = require("./src/routes/roomRoutes");
const deviceRoutes = require("./src/routes/deviceRoutes");
const sensorRoutes = require("./src/routes/sensorRoutes");
const historyRoutes = require("./src/routes/historyRoutes");

const app = express();
const server = http.createServer(app);

const frontendOrigins = (process.env.FRONTEND_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const socketCorsOrigin = frontendOrigins.length > 0 ? frontendOrigins : true;

const io = new Server(server, {
  cors: {
    origin: socketCorsOrigin,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  },
});

setIO(io);

app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin) return callback(null, true);
      if (frontendOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("CORS policy: origin not allowed"));
    },
    credentials: true,
  })
);
app.use(express.json());

connectDB();

app.get("/", (req, res) => {
  res.json({
    success: true,
    data: {
      message: "Digital Twin API is running",
    },
  });
});

io.on("connection", (socket) => {
  console.log("Frontend connected:", socket.id);

  socket.on("disconnect", () => {
    console.log("Frontend disconnected:", socket.id);
  });
});

app.use("/api/buildings", buildingRoutes);
app.use("/api/floors", floorRoutes);
app.use("/api/rooms", roomRoutes);
app.use("/api/devices", deviceRoutes);
app.use("/api/sensors", sensorRoutes);
app.use("/api/history", historyRoutes);

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const status = error?.status || 500;
  const message = error?.message || "Internal server error";
  res.status(status).json({
    success: false,
    error: error?.code || "INTERNAL_SERVER_ERROR",
    message,
  });
});

const PORT = Number(process.env.PORT || 5000);
const SIMULATION_INTERVAL_MS = Number(process.env.SIMULATION_INTERVAL_MS || 15000);

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  startRoomTickLoop(Number.isFinite(SIMULATION_INTERVAL_MS) && SIMULATION_INTERVAL_MS > 0 ? SIMULATION_INTERVAL_MS : 15000);
});