const express = require("express");
const router = express.Router();
const Facility = require("../models/Facility");
const adminAuth = require("../middleware/adminAuth");

const normalizeIdentifier = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

const extractNumericPart = (value) => {
  const digits = String(value || "").match(/\d+/g);
  return digits ? digits.join("") : "";
};

const parseOptionalBoolean = (value) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "occupied", "yes"].includes(normalized)) return true;
    if (["false", "0", "vacant", "no"].includes(normalized)) return false;
  }
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  return null;
};

const parseOptionalNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const STALL_GENDERS = ["male", "female"];

const parseOptionalFlag = (value) => {
  const parsedValue = parseOptionalBoolean(value);
  return parsedValue === null ? undefined : parsedValue;
};

const normalizeStallGender = (value) => {
  const normalizedValue = String(value || "").trim().toLowerCase();
  return STALL_GENDERS.includes(normalizedValue) ? normalizedValue : null;
};

const buildFacilitySignage = (facility, overrides = {}) => {
  const stalls = Array.isArray(facility.stalls) ? facility.stalls : [];

  return {
    male: stalls.some((stall) => stall.gender === "male"),
    female: stalls.some((stall) => stall.gender === "female"),
    disabledFriendly: Boolean(
      overrides.disabledFriendly ?? facility.signage?.disabledFriendly ?? false,
    ),
    femaleSanitation: Boolean(
      overrides.femaleSanitation ?? facility.signage?.femaleSanitation ?? false,
    ),
  };
};

const getResolvedStallNumber = (stallIdValue) => {
  const numeric = extractNumericPart(stallIdValue);
  return numeric ? Number(numeric) : null;
};

const buildStallResponse = (stall) => ({
  stallId: stall.stallId,
  stallObjectId: stall._id,
  stallNumber: getResolvedStallNumber(stall.stallId),
  sensorId: stall.sensorId || null,
  gender: stall.gender,
  occupancy: stall.occupancy,
  status: stall.status,
  hygiene: stall.hygiene,
  lastBehavior: stall.lastBehavior,
  predictedCleanTime: stall.predictedCleanTime || null,
  lastAirValue: stall.lastAirValue,
  lastDistanceCm: stall.lastDistanceCm,
  lastSensorUpdate: stall.lastSensorUpdate,
  lastCleaned: stall.lastCleaned,
});

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const calculatePredictionMinutes = (stall, behaviorOverride) => {
  const hygiene = Number.isFinite(stall.hygiene) ? stall.hygiene : 100;
  const behavior = String(behaviorOverride || stall.lastBehavior || "")
    .trim()
    .toLowerCase();

  let minutes;
  if (hygiene <= 25) minutes = 15;
  else if (hygiene <= 40) minutes = 30;
  else if (hygiene <= 60) minutes = 60;
  else if (hygiene <= 80) minutes = 120;
  else minutes = 180;

  if (behavior === "needs cleaning") minutes = 5;
  else if (behavior === "heavy") minutes = Math.min(minutes, 25);
  else if (behavior === "maint.") minutes = Math.min(minutes, 45);
  else if (behavior === "quick") minutes = Math.max(20, minutes - 20);

  if (stall.status === "Emergency") {
    minutes = 5;
  }

  return clamp(Math.round(minutes), 5, 360);
};

const updatePrediction = (stall, behaviorOverride) => {
  const minutes = calculatePredictionMinutes(stall, behaviorOverride);
  stall.predictedCleanTime = new Date(Date.now() + minutes * 60 * 1000);
};

const resolveFacilityAndStall = async ({
  facilityId,
  facilityName,
  stallId,
  sensorId,
}) => {
  let facilities = [];

  if (facilityId) {
    const facility = await Facility.findById(facilityId);
    if (facility) facilities = [facility];
  } else if (facilityName) {
    facilities = await Facility.find({
      name: { $regex: `^${String(facilityName).trim()}$`, $options: "i" },
    });
  } else {
    facilities = await Facility.find({});
  }

  if (!facilities.length) {
    return { type: "not_found", message: "Facility not found" };
  }

  const identifiers = [stallId, sensorId].filter(Boolean);
  if (!identifiers.length) {
    return {
      type: "invalid",
      message: "Either stallId or sensorId is required",
    };
  }

  const scoredMatches = [];

  facilities.forEach((facility) => {
    facility.stalls.forEach((stall) => {
      const stallKeys = [stall.stallId, stall.sensorId].filter(Boolean);
      const stallObjectId = stall._id ? String(stall._id) : null;
      if (stallObjectId) {
        stallKeys.push(stallObjectId);
      }
      const normalizedStallKeys = stallKeys.map((value) =>
        normalizeIdentifier(value),
      );
      const numericStallKeys = stallKeys
        .map((value) => extractNumericPart(value))
        .filter(Boolean);

      identifiers.forEach((identifier) => {
        const identifierNormalized = normalizeIdentifier(identifier);
        const identifierNumeric = extractNumericPart(identifier);

        if (!identifierNormalized && !identifierNumeric) return;

        if (stall.sensorId && String(stall.sensorId) === String(identifier)) {
          scoredMatches.push({ facility, stall, score: 120, reason: "sensorId-exact" });
          return;
        }

        if (String(stall.stallId) === String(identifier)) {
          scoredMatches.push({ facility, stall, score: 110, reason: "stallId-exact" });
          return;
        }

        if (stallObjectId && String(stallObjectId) === String(identifier)) {
          scoredMatches.push({ facility, stall, score: 105, reason: "stallObjectId-exact" });
          return;
        }

        if (normalizedStallKeys.includes(identifierNormalized)) {
          scoredMatches.push({ facility, stall, score: 90, reason: "normalized-match" });
          return;
        }

        if (identifierNumeric && numericStallKeys.includes(identifierNumeric)) {
          scoredMatches.push({ facility, stall, score: 50, reason: "numeric-match" });
        }
      });
    });
  });

  if (!scoredMatches.length) {
    return {
      type: "not_found",
      message:
        "No matching stall found. Provide facilityId + exact stallId, or configure sensorId on the stall.",
    };
  }

  scoredMatches.sort((a, b) => b.score - a.score);
  const bestScore = scoredMatches[0].score;
  const bestMatches = scoredMatches.filter((m) => m.score === bestScore);

  const uniqueBestMatches = bestMatches.filter(
    (candidate, idx, array) =>
      idx ===
      array.findIndex(
        (other) =>
          String(other.facility._id) === String(candidate.facility._id) &&
          String(other.stall.stallId) === String(candidate.stall.stallId),
      ),
  );

  if (uniqueBestMatches.length > 1) {
    return {
      type: "ambiguous",
      message:
        "Stall identifier matches multiple stalls. Include facilityId or sensorId to disambiguate.",
      candidates: uniqueBestMatches.map((m) => ({
        facilityId: m.facility._id,
        facilityName: m.facility.name,
        stallId: m.stall.stallId,
        sensorId: m.stall.sensorId || null,
      })),
    };
  }

  return {
    type: "ok",
    facility: uniqueBestMatches[0].facility,
    stall: uniqueBestMatches[0].stall,
    matchedBy: uniqueBestMatches[0].reason,
  };
};

const applySensorPayloadToStall = (stall, payload) => {
  const occupancyValue = parseOptionalBoolean(
    payload.occupancy ?? payload.isOccupied,
  );
  const hygieneValue = parseOptionalNumber(payload.hygiene ?? payload.hygieneLevel);
  const airValue = parseOptionalNumber(payload.airValue ?? payload.air ?? payload.rawAir);
  const distanceValue = parseOptionalNumber(payload.distanceCm ?? payload.distance);

  if (occupancyValue !== null) {
    stall.occupancy = occupancyValue;
    stall.status = occupancyValue ? "Occupied" : "Vacant";
  }

  if (hygieneValue !== null) {
    stall.hygiene = Math.max(0, Math.min(100, hygieneValue));
  }

  if (typeof payload.behavior === "string" && payload.behavior.trim()) {
    stall.lastBehavior = payload.behavior.trim();
    if (stall.lastBehavior.toLowerCase() === "needs cleaning") {
      stall.status = "Emergency";
    }
  }

  if (
    typeof payload.status === "string" &&
    ["Vacant", "Occupied", "Emergency"].includes(payload.status)
  ) {
    stall.status = payload.status;
  }

  if (typeof payload.sensorId === "string") {
    const sensorId = payload.sensorId.trim();
    stall.sensorId = sensorId || null;
  }

  if (airValue !== null) {
    stall.lastAirValue = airValue;
  }

  if (distanceValue !== null) {
    stall.lastDistanceCm = distanceValue;
  }

  updatePrediction(stall, payload.behavior);
  stall.lastSensorUpdate = new Date();
};

const handleSensorUpdate = async (req, res) => {
  try {
    const { facilityId, facilityName, stallId, sensorId } = req.body || {};
    const resolution = await resolveFacilityAndStall({
      facilityId,
      facilityName,
      stallId,
      sensorId,
    });

    if (resolution.type === "invalid") {
      return res.status(400).json({ success: false, error: resolution.message });
    }

    if (resolution.type === "not_found") {
      return res.status(404).json({ success: false, error: resolution.message });
    }

    if (resolution.type === "ambiguous") {
      return res
        .status(409)
        .json({ success: false, error: resolution.message, candidates: resolution.candidates });
    }

    const { facility, stall, matchedBy } = resolution;

    applySensorPayloadToStall(stall, req.body || {});
    await facility.save();

    return res.json({
      success: true,
      message: "Sensor update applied",
      matchedBy,
      facility: {
        id: facility._id,
        name: facility.name,
      },
      stall: buildStallResponse(stall),
    });
  } catch (err) {
    console.error(
      "POST sensor update error:",
      err && err.stack ? err.stack : err,
    );
    return res.status(500).json({
      success: false,
      error: err.message,
      stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
    });
  }
};

const handleSensorConfig = async (req, res) => {
  try {
    const query = req.query || {};
    const facilityId = query.facilityId;
    const facilityName = query.facilityName;
    const stallId = query.stallId || query.stall;
    const sensorId = query.sensorId || query.deviceId;

    const resolution = await resolveFacilityAndStall({
      facilityId,
      facilityName,
      stallId,
      sensorId,
    });

    if (resolution.type === "invalid") {
      return res.status(400).json({ success: false, error: resolution.message });
    }

    if (resolution.type === "not_found") {
      return res.status(404).json({ success: false, error: resolution.message });
    }

    if (resolution.type === "ambiguous") {
      return res
        .status(409)
        .json({ success: false, error: resolution.message, candidates: resolution.candidates });
    }

    const { facility, stall, matchedBy } = resolution;

    return res.json({
      success: true,
      message: "Sensor config resolved",
      matchedBy,
      facility: {
        id: facility._id,
        name: facility.name,
        location: facility.location,
        signage: facility.signage,
      },
      stall: buildStallResponse(stall),
    });
  } catch (err) {
    console.error(
      "GET /sensor-config error:",
      err && err.stack ? err.stack : err,
    );
    return res.status(500).json({
      success: false,
      error: err.message,
      stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
    });
  }
};

// GET all facilities
router.get("/facilities", async (req, res) => {
  try {
    const facilities = await Facility.find({});
    res.json(facilities);
  } catch (err) {
    console.error("GET /facilities error:", err && err.stack ? err.stack : err);
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

// POST create facility (admin only)
router.post("/facilities", adminAuth, async (req, res) => {
  try {
    const { name, location, stalls } = req.body;
    if (
      !name ||
      !location ||
      typeof location.lat !== "number" ||
      typeof location.lng !== "number"
    ) {
      return res
        .status(400)
        .json({ error: "Missing or invalid name/location" });
    }

    let stallsArray = [];
    if (Array.isArray(stalls) && stalls.length > 0) {
      for (let idx = 0; idx < stalls.length; idx++) {
        const stall = stalls[idx];
        const stallGender =
          typeof stall.gender === "undefined"
            ? "male"
            : normalizeStallGender(stall.gender);

        if (!stallGender) {
          return res.status(400).json({
            error: `Invalid stall gender for ${stall.stallId || `Stall ${idx + 1}`}`,
          });
        }

        stallsArray.push({
          stallId: stall.stallId || `Stall ${idx + 1}`,
          sensorId: stall.sensorId ? String(stall.sensorId).trim() : null,
          occupancy: !!stall.occupancy,
          hygiene: Math.max(
            0,
            Math.min(100, typeof stall.hygiene === "number" ? stall.hygiene : 100),
          ),
          lastCleaned: stall.lastCleaned ? new Date(stall.lastCleaned) : new Date(),
          gender: stallGender,
          status:
            stall.status && ["Vacant", "Occupied", "Emergency"].includes(stall.status)
              ? stall.status
              : stall.occupancy
                ? "Occupied"
                : "Vacant",
          lastBehavior:
            typeof stall.lastBehavior === "string" && stall.lastBehavior.trim()
              ? stall.lastBehavior.trim()
              : "None",
        });
      }
    } else if (
      typeof req.body.maleCount !== "undefined" ||
      typeof req.body.femaleCount !== "undefined"
    ) {
      const maleN = parseInt(req.body.maleCount, 10) || 0;
      const femaleN = parseInt(req.body.femaleCount, 10) || 0;
      let idx = 1;
      for (let i = 0; i < maleN; i++) {
        stallsArray.push({
          stallId: `Stall ${idx++}`,
          sensorId: null,
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "male",
          status: "Vacant",
          lastBehavior: "None",
        });
      }
      for (let i = 0; i < femaleN; i++) {
        stallsArray.push({
          stallId: `Stall ${idx++}`,
          sensorId: null,
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "female",
          status: "Vacant",
          lastBehavior: "None",
        });
      }
    } else {
      // No counts or stalls provided — require explicit per-gender counts or a stalls array
      return res
        .status(400)
        .json({
          error:
            "You must provide a stalls array or at least one of maleCount/femaleCount",
        });
    }

    if (!stallsArray.length) {
      return res
        .status(400)
        .json({ error: "Facility must include at least one male or female stall" });
    }

    const facility = new Facility({
      name,
      location,
      stalls: stallsArray,
    });
    facility.signage = buildFacilitySignage(facility, {
      disabledFriendly: parseOptionalFlag(req.body.disabledFriendly),
      femaleSanitation: parseOptionalFlag(req.body.femaleSanitation),
    });
    await facility.save();
    res.status(201).json(facility);
  } catch (err) {
    console.error(
      "POST /facilities error:",
      err && err.stack ? err.stack : err,
    );
    // If mongoose validation error, return 400 with details
    if (err.name === "ValidationError") {
      const details = Object.keys(err.errors || {})
        .map((k) => err.errors[k].message)
        .join("; ");
      return res
        .status(400)
        .json({
          error: "Validation failed",
          details,
          stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
        });
    }
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

// POST update sensor (ESP32)
router.get("/sensor-config", handleSensorConfig);
router.post("/update-sensor", handleSensorUpdate);
router.post("/update-status", handleSensorUpdate);

// POST mark cleaned (admin)
router.post("/mark-cleaned", adminAuth, async (req, res) => {
  try {
    const { facilityId, stallId } = req.body;
    if (!facilityId || !stallId)
      return res.status(400).json({ error: "Missing ids" });

    const facility = await Facility.findById(facilityId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    const stall = facility.stalls.find((s) => s.stallId === stallId);
    if (!stall) return res.status(404).json({ error: "Stall not found" });

    stall.hygiene = 100;
    stall.lastCleaned = new Date();
    stall.lastBehavior = "Cleaned";
    if (stall.status === "Emergency") {
      stall.status = stall.occupancy ? "Occupied" : "Vacant";
    }
    updatePrediction(stall, "cleaned");

    await facility.save();
    res.json({ facilityId, stallId, stall });
  } catch (err) {
    console.error(
      "POST /mark-cleaned error:",
      err && err.stack ? err.stack : err,
    );
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

// POST add stalls to an existing facility (admin only)
router.post("/facilities/:id/add-stalls", adminAuth, async (req, res) => {
  try {
    const facilityId = req.params.id;
    const { num, gender } = req.body;
    const n = parseInt(num, 10) || 0;
    if (n <= 0)
      return res.status(400).json({ error: "Invalid number of stalls" });

    const facility = await Facility.findById(facilityId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    if (!STALL_GENDERS.includes(gender)) {
      return res.status(400).json({ error: "Invalid stall type" });
    }

    const validGender = gender;
    const startingIndex = facility.stalls.length + 1;
    for (let i = 0; i < n; i++) {
      facility.stalls.push({
        stallId: `Stall ${startingIndex + i}`,
        sensorId: null,
        occupancy: false,
        hygiene: 100,
        lastCleaned: new Date(),
        gender: validGender,
        status: "Vacant",
        lastBehavior: "None",
      });
    }

    // Ensure derived count is current
    facility.totalStalls = facility.stalls.length;
    facility.signage = buildFacilitySignage(facility);

    await facility.save();
    res.json(facility);
  } catch (err) {
    console.error(
      "POST /facilities/:id/add-stalls error:",
      err && err.stack ? err.stack : err,
    );
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

// PUT update facility metadata and stall counts - admin only
router.put("/facilities/:id", adminAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, maleCount, femaleCount } = req.body;
    const facility = await Facility.findById(id);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    if (typeof name === "string") facility.name = name;

    const disabledFriendlyOverride = parseOptionalFlag(req.body.disabledFriendly);
    const femaleSanitationOverride = parseOptionalFlag(
      req.body.femaleSanitation,
    );

    // If counts provided, adjust stalls to match target counts
    const shouldUpdateStallCounts =
      typeof maleCount !== "undefined" || typeof femaleCount !== "undefined";

    if (shouldUpdateStallCounts) {
      const targetMale = parseInt(maleCount, 10) || 0;
      const targetFemale = parseInt(femaleCount, 10) || 0;

      // current counts
      const currentMale = facility.stalls.filter(
        (s) => s.gender === "male",
      ).length;
      const currentFemale = facility.stalls.filter(
        (s) => s.gender === "female",
      ).length;

      // helper to remove N stalls of a given gender (remove the last ones)
      const removeStalls = (gender, n) => {
        if (n <= 0) return;
        // iterate from end
        for (let i = facility.stalls.length - 1; i >= 0 && n > 0; i--) {
          if (facility.stalls[i].gender === gender) {
            facility.stalls.splice(i, 1);
            n--;
          }
        }
      };

      // helper to add N stalls of a given gender
      const addStalls = (gender, n) => {
        if (n <= 0) return;
        let idx = facility.stalls.length + 1;
        for (let i = 0; i < n; i++) {
          facility.stalls.push({
            stallId: `Stall ${idx++}`,
            sensorId: null,
            occupancy: false,
            hygiene: 100,
            lastCleaned: new Date(),
            gender,
            status: "Vacant",
            lastBehavior: "None",
          });
        }
      };

      // Males
      if (targetMale < currentMale)
        removeStalls("male", currentMale - targetMale);
      else if (targetMale > currentMale)
        addStalls("male", targetMale - currentMale);

      // Females
      if (targetFemale < currentFemale)
        removeStalls("female", currentFemale - targetFemale);
      else if (targetFemale > currentFemale)
        addStalls("female", targetFemale - currentFemale);

      facility.totalStalls = facility.stalls.length;
    }

    if (
      shouldUpdateStallCounts ||
      typeof disabledFriendlyOverride !== "undefined" ||
      typeof femaleSanitationOverride !== "undefined"
    ) {
      facility.signage = buildFacilitySignage(facility, {
        disabledFriendly: disabledFriendlyOverride,
        femaleSanitation: femaleSanitationOverride,
      });
    }

    await facility.save();
    res.json(facility);
  } catch (err) {
    console.error(
      "PUT /facilities/:id error:",
      err && err.stack ? err.stack : err,
    );
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

// PATCH update a specific stall's metadata (gender, hygiene, occupancy) - admin only
router.patch("/facilities/:id/stalls/:stallId", adminAuth, async (req, res) => {
  try {
    const { id, stallId } = req.params;
    const { gender, hygiene, occupancy, sensorId, status, lastBehavior } =
      req.body;
    const facility = await Facility.findById(id);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    const stall = facility.stalls.find((s) => s.stallId === stallId);
    if (!stall) return res.status(404).json({ error: "Stall not found" });

    if (typeof gender !== "undefined") {
      const normalizedGender = normalizeStallGender(gender);
      if (!normalizedGender) {
        return res.status(400).json({ error: "Invalid stall gender" });
      }
      stall.gender = normalizedGender;
    }
    if (typeof hygiene === "number")
      stall.hygiene = Math.max(0, Math.min(100, hygiene));
    if (typeof occupancy === "boolean") {
      stall.occupancy = occupancy;
      stall.status = occupancy ? "Occupied" : "Vacant";
    }
    const sensorIdWasProvided = typeof sensorId === "string";
    const normalizedSensorId = sensorIdWasProvided ? sensorId.trim() : null;
    if (sensorIdWasProvided) stall.sensorId = normalizedSensorId || null;
    if (status && ["Vacant", "Occupied", "Emergency"].includes(status)) {
      stall.status = status;
    }
    if (typeof lastBehavior === "string" && lastBehavior.trim()) {
      stall.lastBehavior = lastBehavior.trim();
    }

    if (
      typeof hygiene === "number" ||
      typeof occupancy === "boolean" ||
      (typeof lastBehavior === "string" && lastBehavior.trim()) ||
      (status && ["Vacant", "Occupied", "Emergency"].includes(status))
    ) {
      updatePrediction(stall, lastBehavior);
    }

    facility.signage = buildFacilitySignage(facility);

    await facility.save();
    res.json({
      facilityId: id,
      facilityName: facility.name,
      stallId,
      stall,
      sensorMapping: normalizedSensorId
        ? {
            sensorId: normalizedSensorId,
            facilityId: id,
            facilityName: facility.name,
            stallId,
            gender: stall.gender,
          }
        : null,
    });
  } catch (err) {
    console.error(
      "PATCH /facilities/:id/stalls/:stallId error:",
      err && err.stack ? err.stack : err,
    );
    res
      .status(500)
      .json({
        error: err.message,
        stack: process.env.NODE_ENV !== "production" ? err.stack : undefined,
      });
  }
});

module.exports = router;
