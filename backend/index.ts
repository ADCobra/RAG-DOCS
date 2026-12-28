import dotenv from "dotenv";
import path from "path";

// Load env before anything reads it. backend/.env is the documented place;
// config/.env still works for existing setups.
dotenv.config({ path: [path.resolve(".env"), path.resolve("config/.env")], quiet: true });

import app from "./app";
import connectDB from "./config/mongodb";
import { startJobs } from "./utils/jobs";
import { goLive, tell } from "./utils/live";
import { keepErasingIdleGuests } from "./utils/guests";

for (const name of ["MONGO_URL", "JWT_SECRET", "FASTAPI_URL", "FASTAPI_KEY"]) {
  if (!process.env[name]) {
    console.error(`Missing environment variable ${name}`);
    process.exit(1);
  }
}

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  keepErasingIdleGuests();
  // On free hosting both services sleep. Waking the AI service now saves the visitor a second wait.
  fetch(`${process.env.FASTAPI_URL}/health`).catch(() => {});
  const server = app.listen(PORT, () => console.log(`Server is running on http://localhost:${PORT}`));
  goLive(server);
  startJobs(tell).catch((error) => console.error("Background reviews are off:", error));
});
