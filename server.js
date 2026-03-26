require("dotenv").config();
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

    app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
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