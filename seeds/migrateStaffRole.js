require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");

const migrateStaffRole = async () => {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/e-loo-system";

  try {
    await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    const result = await User.updateMany(
      { role: "staff" },
      { $set: { role: "cleaning-staff" } },
    );

    console.log(
      `✅ Role migration complete. Matched: ${result.matchedCount}, Updated: ${result.modifiedCount}`,
    );
    process.exit(0);
  } catch (error) {
    console.error("❌ Role migration failed:", error.message);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

migrateStaffRole();