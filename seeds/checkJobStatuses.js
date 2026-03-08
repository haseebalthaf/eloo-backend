require("dotenv").config();
const mongoose = require("mongoose");
const Job = require("../models/Job");

const checkJobStatuses = async () => {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/e-loo-system";

  try {
    await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    const statuses = await Job.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    console.log(JSON.stringify(statuses, null, 2));
    process.exit(0);
  } catch (error) {
    console.error("❌ Failed to check job statuses:", error.message);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

checkJobStatuses();