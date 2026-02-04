const express = require("express");
const router = express.Router();
const Facility = require("../models/Facility");
const adminAuth = require("../middleware/adminAuth");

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
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "male",
        });
      }
      for (let i = 0; i < femaleN; i++) {
        stallsArray.push({
          stallId: `Stall ${idx++}`,
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "female",
        });
      }
      for (let i = 0; i < disabledN; i++) {
        stallsArray.push({
          stallId: `Stall ${idx++}`,
          occupancy: false,
          hygiene: 100,
          lastCleaned: new Date(),
          gender: "disabled",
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
router.post("/update-sensor", async (req, res) => {
  try {
    const { facilityId, stallId, occupancy, hygiene } = req.body;
    if (!facilityId || !stallId)
      return res.status(400).json({ error: "Missing ids" });

    const facility = await Facility.findById(facilityId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    const stall = facility.stalls.find((s) => s.stallId === stallId);
    if (!stall) return res.status(404).json({ error: "Stall not found" });

    if (typeof occupancy === "boolean") stall.occupancy = occupancy;
    if (typeof hygiene === "number")
      stall.hygiene = Math.max(0, Math.min(100, hygiene));

    await facility.save();
    res.json({ facilityId, stallId, stall });
  } catch (err) {
    console.error(
      "POST /update-sensor error:",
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
        occupancy: false,
        hygiene: 100,
        lastCleaned: new Date(),
        gender: validGender,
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
            occupancy: false,
            hygiene: 100,
            lastCleaned: new Date(),
            gender,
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
    const { gender, hygiene, occupancy } = req.body;
    const facility = await Facility.findById(id);
    if (!facility) return res.status(404).json({ error: "Facility not found" });

    const stall = facility.stalls.find((s) => s.stallId === stallId);
    if (!stall) return res.status(404).json({ error: "Stall not found" });

    if (gender && ["male", "female", "disabled"].includes(gender))
      stall.gender = gender;
    if (typeof hygiene === "number")
      stall.hygiene = Math.max(0, Math.min(100, hygiene));
    if (typeof occupancy === "boolean") stall.occupancy = occupancy;

    await facility.save();
    res.json({ facilityId: id, stallId, stall });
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
