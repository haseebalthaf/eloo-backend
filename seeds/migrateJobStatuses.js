require("dotenv").config();
const mongoose = require("mongoose");
const Job = require("../models/Job");

const validStatuses = ["pending", "accepted", "done"];

const invalidStatusFilter = {
  $or: [
    { status: { $exists: false } },
    { status: null },
    { status: "" },
    { status: { $nin: validStatuses } },
  ],
};

const migrateJobStatuses = async () => {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/e-loo-system";

  try {
    await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    const assignedUpdate = await Job.updateMany(
      {
        $and: [invalidStatusFilter, { assignedTo: { $ne: null } }],
      },
      { $set: { status: "accepted" } },
    );

    const unassignedUpdate = await Job.updateMany(
      {
        $and: [
          invalidStatusFilter,
          { $or: [{ assignedTo: null }, { assignedTo: { $exists: false } }] },
        ],
      },
      { $set: { status: "pending" } },
    );

    console.log(
      `✅ Job status migration complete. Updated accepted: ${assignedUpdate.modifiedCount}, updated pending: ${unassignedUpdate.modifiedCount}`,
    );
    process.exit(0);
  } catch (error) {
    console.error("❌ Job status migration failed:", error.message);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

migrateJobStatuses();