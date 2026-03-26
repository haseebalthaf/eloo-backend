const mongoose = require("mongoose");

const StallSchema = new mongoose.Schema({
  stallId: { type: String, required: true },
  sensorId: { type: String, default: null, trim: true },
  price: { type: Number, min: 0, default: 0 },
  occupancy: { type: Boolean, default: false },
  hygiene: { type: Number, min: 0, max: 100, default: 100 },
  lastCleaned: { type: Date, default: Date.now },
  gender: { type: String, enum: ['male', 'female'], default: 'male' },
  status: {
    type: String,
    enum: ["Vacant", "Occupied", "Emergency"],
    default: "Vacant",
  },
  lastBehavior: { type: String, default: "None" },
  predictedCleanTime: { type: Date, default: null },
  lastSensorUpdate: { type: Date, default: null },
  lastAirValue: { type: Number, default: null },
  lastDistanceCm: { type: Number, default: null },
  cleanedAckPending: { type: Boolean, default: false },
  cleanedAckRequestedAt: { type: Date, default: null },
  cleanedAckDeliveredAt: { type: Date, default: null },
});

const FacilitySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    location: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    totalStalls: { type: Number, default: 0 },
    stalls: { type: [StallSchema], default: [] },
    signage: {
      male: { type: Boolean, default: false },
      female: { type: Boolean, default: false },
      disabledFriendly: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

FacilitySchema.pre("save", function () {
  if (this.stalls) {
    this.totalStalls = this.stalls.length;
  }
});

module.exports = mongoose.model("Facility", FacilitySchema);
