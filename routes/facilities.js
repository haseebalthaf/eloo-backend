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

const getResolvedStallNumber = (stallIdValue) => {
  const numeric = extractNumericPart(stallIdValue);
  return numeric ? Number(numeric) : null;
};

const buildStallResponse = (stall) => ({
  stallId: stall.stallId,
  stallNumber: getResolvedStallNumber(stall.stallId),
  sensorId: stall.sensorId || null,
  gender: stall.gender,
  occupancy: stall.occupancy,
  status: stall.status,
  hygiene: stall.hygiene,
  lastBehavior: stall.lastBehavior,
  lastAirValue: stall.lastAirValue,
  lastDistanceCm: stall.lastDistanceCm,
  lastSensorUpdate: stall.lastSensorUpdate,
  lastCleaned: stall.lastCleaned,
});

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
    const { name, location, totalStalls, stalls } = req.body;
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
      stallsArray = stalls.map((s, idx) => ({
        stallId: s.stallId || `Stall ${idx + 1}`,
        sensorId: s.sensorId ? String(s.sensorId).trim() : null,
        occupancy: !!s.occupancy,
        hygiene: Math.max(
          0,
          Math.min(100, typeof s.hygiene === "number" ? s.hygiene : 100),
        ),
        lastCleaned: s.lastCleaned ? new Date(s.lastCleaned) : new Date(),
        gender:
          s.gender && ["male", "female", "disabled"].includes(s.gender)
            ? s.gender
            : "male",
        status:
          s.status && ["Vacant", "Occupied", "Emergency"].includes(s.status)
            ? s.status
            : s.occupancy
              ? "Occupied"
              : "Vacant",
        lastBehavior:
          typeof s.lastBehavior === "string" && s.lastBehavior.trim()
            ? s.lastBehavior.trim()
            : "None",
      }));
    } else if (
      typeof req.body.maleCount !== "undefined" ||
      typeof req.body.femaleCount !== "undefined" ||
      typeof req.body.disabledCount !== "undefined"
    ) {
      const maleN = parseInt(req.body.maleCount, 10) || 0;
      const femaleN = parseInt(req.body.femaleCount, 10) || 0;
      const disabledN = parseInt(req.body.disabledCount, 10) || 0;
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
      for (let i = 0; i < disabledN; i++) {
        stallsArray.push({
          stallId: `Stall ${idx++}`,
          sensorId: null,
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "disabled",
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
            "You must provide a stalls array or at least one of maleCount/femaleCount/disabledCount",
        });
    }

    // Normalize incoming stall genders: convert legacy 'unisex' -> 'male'
    stallsArray = stallsArray.map((s) => ({
      ...s,
      gender:
        s.gender === "unisex"
          ? "male"
          : ["male", "female", "disabled"].includes(s.gender)
            ? s.gender
            : "male",
    }));

    // Compute signage automatically based on stalls present
    const signageObj = {
      male: stallsArray.some((s) => s.gender === "male"),
      female: stallsArray.some((s) => s.gender === "female"),
      disabledFriendly: stallsArray.some((s) => s.gender === "disabled"),
    };

    const facility = new Facility({
      name,
      location,
      stalls: stallsArray,
      signage: signageObj,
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

    const validGender = ["male", "female", "disabled"].includes(gender)
      ? gender
      : "male";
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

// POST migrate legacy 'unisex' stall genders to a target (admin only)
router.post("/facilities/migrate-genders", adminAuth, async (req, res) => {
  try {
    const { target } = req.body; // expected 'male'|'female'|'disabled'
    if (!["male", "female", "disabled"].includes(target))
      return res.status(400).json({ error: "Invalid target" });

    const facilities = await Facility.find({});
    let updated = 0;
    for (const f of facilities) {
      let changed = false;
      f.stalls.forEach((s) => {
        if (s.gender === "unisex") {
          s.gender = target;
          changed = true;
          updated++;
        }
      });
      if (changed) await f.save();
    }

    res.json({ message: "Migration complete", updated });
  } catch (err) {
    console.error(
      "POST /facilities/migrate-genders error:",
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
    const { name, maleCount, femaleCount, disabledCount } = req.body;
    const facility = await Facility.findById(id);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    if (typeof name === "string") facility.name = name;

    // If counts provided, adjust stalls to match target counts
    if (
      typeof maleCount !== "undefined" ||
      typeof femaleCount !== "undefined" ||
      typeof disabledCount !== "undefined"
    ) {
      const targetMale = parseInt(maleCount, 10) || 0;
      const targetFemale = parseInt(femaleCount, 10) || 0;
      const targetDisabled = parseInt(disabledCount, 10) || 0;

      // current counts
      const currentMale = facility.stalls.filter(
        (s) => s.gender === "male",
      ).length;
      const currentFemale = facility.stalls.filter(
        (s) => s.gender === "female",
      ).length;
      const currentDisabled = facility.stalls.filter(
        (s) => s.gender === "disabled",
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

      // Disabled
      if (targetDisabled < currentDisabled)
        removeStalls("disabled", currentDisabled - targetDisabled);
      else if (targetDisabled > currentDisabled)
        addStalls("disabled", targetDisabled - currentDisabled);

      // Recompute signage automatically
      facility.signage = {
        male: facility.stalls.some((s) => s.gender === "male"),
        female: facility.stalls.some((s) => s.gender === "female"),
        disabledFriendly: facility.stalls.some((s) => s.gender === "disabled"),
      };

      facility.totalStalls = facility.stalls.length;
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

    if (gender && ["male", "female", "disabled"].includes(gender))
      stall.gender = gender;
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
