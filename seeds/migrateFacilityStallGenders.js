require("dotenv").config();
const mongoose = require("mongoose");
const Facility = require("../models/Facility");

const VALID_GENDERS = ["male", "female"];

const inferReplacementGender = (facility) => {
  const maleCount = facility.stalls.filter((stall) => stall.gender === "male").length;
  const femaleCount = facility.stalls.filter((stall) => stall.gender === "female").length;

  if (maleCount === 0 && femaleCount > 0) {
    return "female";
  }

  return "male";
};

const migrateFacilityStallGenders = async () => {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/e-loo-system";

  try {
    await mongoose.connect(mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    const facilities = await Facility.find({});
    let updatedFacilities = 0;
    let convertedDisabledStalls = 0;
    let convertedLegacyStalls = 0;

    for (const facility of facilities) {
      const replacementGender = inferReplacementGender(facility);
      let changed = false;
      let disabledFriendly = Boolean(facility.signage?.disabledFriendly);

      facility.stalls.forEach((stall) => {
        const normalizedGender = String(stall.gender || "").trim().toLowerCase();

        if (normalizedGender === "disabled") {
          stall.gender = replacementGender;
          disabledFriendly = true;
          convertedDisabledStalls += 1;
          changed = true;
          return;
        }

        if (normalizedGender === "unisex" || !VALID_GENDERS.includes(normalizedGender)) {
          stall.gender = replacementGender;
          convertedLegacyStalls += 1;
          changed = true;
          return;
        }

        if (stall.gender !== normalizedGender) {
          stall.gender = normalizedGender;
          changed = true;
        }
      });

      const nextSignage = {
        male: facility.stalls.some((stall) => stall.gender === "male"),
        female: facility.stalls.some((stall) => stall.gender === "female"),
        disabledFriendly,
        femaleSanitation: Boolean(facility.signage?.femaleSanitation),
      };

      if (
        !facility.signage ||
        facility.signage.male !== nextSignage.male ||
        facility.signage.female !== nextSignage.female ||
        facility.signage.disabledFriendly !== nextSignage.disabledFriendly ||
        facility.signage.femaleSanitation !== nextSignage.femaleSanitation
      ) {
        facility.signage = nextSignage;
        changed = true;
      }

      if (changed) {
        await facility.save();
        updatedFacilities += 1;
      }
    }

    console.log(
      `✅ Facility stall migration complete. Updated facilities: ${updatedFacilities}, converted disabled stalls: ${convertedDisabledStalls}, converted other legacy stalls: ${convertedLegacyStalls}`,
    );
    process.exit(0);
  } catch (error) {
    console.error("❌ Facility stall migration failed:", error.message);
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

migrateFacilityStallGenders();