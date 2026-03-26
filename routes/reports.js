const express = require("express");
const Facility = require("../models/Facility");
const Job = require("../models/Job");
const adminAuth = require("../middleware/adminAuth");

const router = express.Router();

const toFiniteNumber = (value, fallback = 0) =>
  Number.isFinite(value) ? value : fallback;

const buildFacilityReport = (facility) => {
  const stalls = Array.isArray(facility?.stalls) ? facility.stalls : [];

  const totalStalls = stalls.length;
  const occupiedStalls = stalls.filter((stall) => Boolean(stall.occupancy)).length;
  const emergencyStalls = stalls.filter((stall) => stall.status === "Emergency").length;
  const maleStalls = stalls.filter((stall) => stall.gender === "male").length;
  const femaleStalls = stalls.filter((stall) => stall.gender === "female").length;
  const hygieneValues = stalls
    .map((stall) => toFiniteNumber(stall.hygiene, null))
    .filter((value) => Number.isFinite(value));
  const avgHygiene = hygieneValues.length
    ? Number(
        (
          hygieneValues.reduce((total, hygiene) => total + hygiene, 0) /
          hygieneValues.length
        ).toFixed(2),
      )
    : null;

  const prices = stalls
    .map((stall) => toFiniteNumber(stall.price, null))
    .filter((value) => Number.isFinite(value) && value >= 0);
  const avgPrice = prices.length
    ? Number((prices.reduce((total, price) => total + price, 0) / prices.length).toFixed(2))
    : 0;

  return {
    facilityId: facility._id,
    facilityName: facility.name,
    updatedAt: facility.updatedAt,
    totalStalls,
    occupiedStalls,
    vacantStalls: Math.max(0, totalStalls - occupiedStalls),
    emergencyStalls,
    maleStalls,
    femaleStalls,
    freeStalls: stalls.filter((stall) => toFiniteNumber(stall.price, 0) <= 0).length,
    paidStalls: stalls.filter((stall) => toFiniteNumber(stall.price, 0) > 0).length,
    avgHygiene,
    avgPrice,
  };
};

const getJobStatusSummary = async () => {
  const groupedJobs = await Job.aggregate([
    {
      $group: {
        _id: "$status",
        count: { $sum: 1 },
      },
    },
  ]);

  const summary = {
    pending: 0,
    accepted: 0,
    done: 0,
  };

  groupedJobs.forEach((entry) => {
    const key = String(entry._id || "").toLowerCase();
    if (Object.prototype.hasOwnProperty.call(summary, key)) {
      summary[key] = entry.count;
    }
  });

  return summary;
};

const SRI_LANKA_PLACE_COORDINATES = [
  { area: "Colombo", lat: 6.9271, lng: 79.8612 },
  { area: "Kandy", lat: 7.2906, lng: 80.6337 },
  { area: "Galle", lat: 6.0535, lng: 80.221 },
  { area: "Jaffna", lat: 9.6615, lng: 80.0255 },
  { area: "Negombo", lat: 7.2083, lng: 79.8358 },
  { area: "Kurunegala", lat: 7.4863, lng: 80.3623 },
  { area: "Matara", lat: 5.9549, lng: 80.555 },
  { area: "Anuradhapura", lat: 8.3114, lng: 80.4037 },
  { area: "Batticaloa", lat: 7.7102, lng: 81.6924 },
  { area: "Ratnapura", lat: 6.6828, lng: 80.3992 },
  { area: "Trincomalee", lat: 8.5874, lng: 81.2152 },
  { area: "Nuwara Eliya", lat: 6.9497, lng: 80.7891 },
];

const SRI_LANKA_VENUE_PREFIXES = [
  "Ceylon Brew",
  "Kottu Corner",
  "Spice Garden",
  "Lanka Street Bites",
  "Serendib Cafe",
  "Tea & Tukka",
  "Pol Roti Hub",
  "Island Roast",
  "Lotus Leaf Kitchen",
  "Mango Tree Bistro",
  "Harbour View Cafe",
  "Pettah Quick Eats",
];

const SRI_LANKA_VENUE_TYPES = ["Cafe", "Store", "Food Court", "Bites", "Eatery"];

const pickRandom = (items) => items[Math.floor(Math.random() * items.length)];

const buildSriLankaDummyName = (sequence) => {
  const prefix = pickRandom(SRI_LANKA_VENUE_PREFIXES);
  const type = pickRandom(SRI_LANKA_VENUE_TYPES);
  const place = pickRandom(SRI_LANKA_PLACE_COORDINATES);
  return `${prefix} ${type} - ${place.area} ${sequence}`;
};

const buildSriLankaCoordinates = () => {
  const place = pickRandom(SRI_LANKA_PLACE_COORDINATES);
  const latOffset = (Math.random() - 0.5) * 0.02;
  const lngOffset = (Math.random() - 0.5) * 0.02;

  return {
    lat: Number((place.lat + latOffset).toFixed(6)),
    lng: Number((place.lng + lngOffset).toFixed(6)),
  };
};

router.get("/overall", adminAuth, async (req, res) => {
  try {
    const facilities = await Facility.find({}).lean();
    const facilityReports = facilities.map(buildFacilityReport);

    const totals = facilityReports.reduce(
      (accumulator, current) => {
        accumulator.totalFacilities += 1;
        accumulator.totalStalls += current.totalStalls;
        accumulator.occupiedStalls += current.occupiedStalls;
        accumulator.vacantStalls += current.vacantStalls;
        accumulator.emergencyStalls += current.emergencyStalls;
        accumulator.maleStalls += current.maleStalls;
        accumulator.femaleStalls += current.femaleStalls;
        accumulator.freeStalls += current.freeStalls;
        accumulator.paidStalls += current.paidStalls;
        accumulator.hygieneSum +=
          Number.isFinite(current.avgHygiene) && current.totalStalls > 0
            ? current.avgHygiene * current.totalStalls
            : 0;
        accumulator.priceSum += current.avgPrice * current.totalStalls;

        return accumulator;
      },
      {
        totalFacilities: 0,
        totalStalls: 0,
        occupiedStalls: 0,
        vacantStalls: 0,
        emergencyStalls: 0,
        maleStalls: 0,
        femaleStalls: 0,
        freeStalls: 0,
        paidStalls: 0,
        hygieneSum: 0,
        priceSum: 0,
      },
    );

    const jobSummary = await getJobStatusSummary();

    return res.json({
      generatedAt: new Date().toISOString(),
      facilities: {
        totalFacilities: totals.totalFacilities,
        totalStalls: totals.totalStalls,
        occupiedStalls: totals.occupiedStalls,
        vacantStalls: totals.vacantStalls,
        emergencyStalls: totals.emergencyStalls,
        maleStalls: totals.maleStalls,
        femaleStalls: totals.femaleStalls,
        freeStalls: totals.freeStalls,
        paidStalls: totals.paidStalls,
        occupancyRate:
          totals.totalStalls > 0
            ? Number(((totals.occupiedStalls / totals.totalStalls) * 100).toFixed(2))
            : 0,
        avgHygiene:
          totals.totalStalls > 0
            ? Number((totals.hygieneSum / totals.totalStalls).toFixed(2))
            : null,
        avgPrice:
          totals.totalStalls > 0
            ? Number((totals.priceSum / totals.totalStalls).toFixed(2))
            : 0,
      },
      jobs: {
        ...jobSummary,
        total: jobSummary.pending + jobSummary.accepted + jobSummary.done,
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to generate overall report",
      error: error.message,
    });
  }
});

router.get("/facilities", adminAuth, async (req, res) => {
  try {
    const facilities = await Facility.find({}).lean();
    const facilityReports = facilities.map(buildFacilityReport);

    return res.json({
      generatedAt: new Date().toISOString(),
      totalFacilities: facilityReports.length,
      reports: facilityReports,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to generate facility report",
      error: error.message,
    });
  }
});

router.post("/dummy-facilities", adminAuth, async (req, res) => {
  try {
    const facilityCount = Math.max(1, Math.min(30, Number(req.body?.facilityCount) || 8));
    const minStallsPerFacility = Math.max(
      2,
      Math.min(20, Number(req.body?.minStallsPerFacility) || 4),
    );
    const maxStallsPerFacility = Math.max(
      minStallsPerFacility,
      Math.min(30, Number(req.body?.maxStallsPerFacility) || 10),
    );

    const createdFacilities = [];

    for (let index = 0; index < facilityCount; index += 1) {
      const stallsInFacility =
        minStallsPerFacility +
        Math.floor(Math.random() * (maxStallsPerFacility - minStallsPerFacility + 1));
      const stalls = [];

      for (let stallIndex = 0; stallIndex < stallsInFacility; stallIndex += 1) {
        const isMale = stallIndex % 2 === 0;
        const occupancy = Math.random() < 0.38;
        const hygiene = Math.max(20, Math.min(100, Math.round(40 + Math.random() * 60)));
        const status = hygiene < 30 ? "Emergency" : occupancy ? "Occupied" : "Vacant";

        stalls.push({
          stallId: `Stall ${stallIndex + 1}`,
          sensorId: null,
          price: Math.random() < 0.35 ? 0 : Number((0.2 + Math.random() * 1.8).toFixed(2)),
          occupancy,
          hygiene,
          lastCleaned: new Date(Date.now() - Math.floor(Math.random() * 6) * 60 * 60 * 1000),
          gender: isMale ? "male" : "female",
          status,
          lastBehavior: status === "Emergency" ? "needs cleaning" : "None",
        });
      }

      const facility = new Facility({
        name: buildSriLankaDummyName(index + 1),
        location: buildSriLankaCoordinates(),
        stalls,
      });

      facility.signage = {
        male: stalls.some((stall) => stall.gender === "male"),
        female: stalls.some((stall) => stall.gender === "female"),
        disabledFriendly: Math.random() < 0.3,
      };

      await facility.save();
      createdFacilities.push(facility);
    }

    return res.status(201).json({
      message: "Sri Lanka dummy facilities generated successfully",
      facilitiesCreated: createdFacilities.length,
      jobsCreated: 0,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Failed to generate dummy facilities",
      error: error.message,
    });
  }
});

module.exports = router;
