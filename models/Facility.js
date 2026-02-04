const mongoose = require("mongoose");

const StallSchema = new mongoose.Schema({
  stallId: { type: String, required: true },
  occupancy: { type: Boolean, default: false },
  hygiene: { type: Number, min: 0, max: 100, default: 100 },
  lastCleaned: { type: Date, default: Date.now },
  gender: { type: String, enum: ['male', 'female', 'disabled'], default: 'male' },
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

// OLD (Causing Error)
// FacilitySchema.pre('save', function (next) {
//   this.totalStalls = this.stalls.length;
//   next();
// });

FacilitySchema.pre("save", function () {
  if (this.stalls) {
    this.totalStalls = this.stalls.length;
  }
});

module.exports = mongoose.model("Facility", FacilitySchema);
