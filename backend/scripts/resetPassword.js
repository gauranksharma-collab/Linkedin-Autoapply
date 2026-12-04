// Admin password reset.
//   node scripts/resetPassword.js <email> [newPassword]
// If no password is given, a strong random one is generated and printed.
// Bumps tokenVersion so any existing JWT for this user stops working.
require("dotenv").config();
const crypto = require("crypto");
const mongoose = require("mongoose");
const User = require("../models/User");

function randomPassword() {
  // url-safe, no ambiguous +/ characters
  return crypto.randomBytes(12).toString("base64").replace(/[+/=]/g, "").slice(0, 16);
}

async function main() {
  const email = (process.argv[2] || "").toLowerCase().trim();
  if (!email) {
    console.error("Usage: node scripts/resetPassword.js <email> [newPassword]");
    process.exit(1);
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set (check backend/.env)");

  const password = process.argv[3] || randomPassword();

  await mongoose.connect(process.env.MONGODB_URI);
  const user = await User.findOne({ email });
  if (!user) {
    console.error(`No account found for ${email}`);
    await mongoose.disconnect();
    process.exit(2);
  }

  user.password = password; // User pre-save hook bcrypt-hashes it
  user.tokenVersion = (user.tokenVersion || 0) + 1; // invalidate old sessions
  await user.save();
  await mongoose.disconnect();

  console.log("\nPassword reset successful");
  console.log("  email:   ", email);
  console.log("  password:", password);
  console.log("\nExisting logins for this account have been signed out.\n");
}

main().catch((err) => {
  console.error("Reset failed:", err.message);
  process.exit(1);
});
