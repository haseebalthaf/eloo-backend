require("dotenv").config();
const fs = require("fs");
const https = require("https");
const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const authRoutes = require("./routes/auth");
const facilityRoutes = require("./routes/facilities");
const roleRoutes = require("./routes/roles");
const jobRoutes = require("./routes/job");
const reportRoutes = require("./routes/reports");

const app = express();
const PORT = process.env.PORT || 5000; // Moved to top

const toBool = (value, fallback = false) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(normalized)) return true;
    if (["0", "false", "no", "off"].includes(normalized)) return false;
  }
  return fallback;
};

const sensorHandshakeMode = String(process.env.SENSOR_HANDSHAKE_MODE || "off")
  .trim()
  .toLowerCase();
const tlsEnabled = toBool(process.env.TLS_ENABLED, false);

if (toBool(process.env.TRUST_PROXY, false) || toBool(process.env.SENSOR_MTLS_TRUST_PROXY, false)) {
  app.set("trust proxy", true);
}

// Middleware
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    methods: ['GET','POST','PUT','DELETE','OPTIONS'],
    allowedHeaders: ['Content-Type','Authorization'],
  })
);
app.use(express.json());

// Routes
app.use("/api/auth", authRoutes);
app.use("/api", facilityRoutes);
app.use("/api/roles", roleRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/reports", reportRoutes);

mongoose
  .connect(
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/e-loo-system",
    {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    }
  )
  .then(() => {
    console.log("✅ MongoDB connected successfully");

    if (tlsEnabled) {
      const keyPath = process.env.TLS_KEY_PATH;
      const certPath = process.env.TLS_CERT_PATH;
      const caPath = process.env.TLS_CA_PATH;

      if (!keyPath || !certPath) {
        throw new Error(
          "TLS is enabled but TLS_KEY_PATH or TLS_CERT_PATH is missing.",
        );
      }

      const tlsOptions = {
        key: fs.readFileSync(keyPath),
        cert: fs.readFileSync(certPath),
        requestCert:
          toBool(process.env.TLS_REQUEST_CLIENT_CERT, false) ||
          sensorHandshakeMode !== "off",
        rejectUnauthorized: false,
      };

      if (caPath) {
        tlsOptions.ca = fs.readFileSync(caPath);
      }

      https.createServer(tlsOptions, app).listen(PORT, () => {
        console.log(`🔒 HTTPS server running on port ${PORT}`);
      });
      return;
    }

    app.listen(PORT, () => {
      console.log(`🚀 HTTP server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("\n\n---------------------------------------");
    console.error("❌ MONGODB NOT CONNECTED");
    console.error("---------------------------------------");
    console.error("Reason:", err.message);
    console.error("---------------------------------------\n\n");
  });

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    message: err.message || "Server error",
    error: process.env.NODE_ENV === "development" ? err : {},
  });
});