import User from "../models/userModel";
import { deleteUser } from "./deleteChats";

const HOUR = 60 * 60 * 1000;

/** How long a guest can stay away before everything they added is erased. */
export const guestHours = () => Number(process.env.GUEST_HOURS) || 24;

/**
 * Erases guests who left without logging out, with their contracts, and returns how many.
 *
 * They are marked first. A marked account can't be used any more, so nothing new
 * can arrive while its data is being removed. If removing fails, the mark stays
 * and the next run tries again.
 */
export const eraseIdleGuests = async () => {
  const cutoff = new Date(Date.now() - guestHours() * HOUR);
  await User.updateMany(
    // Accounts from before visits were recorded have no lastSeenAt.
    { provider: "guest", createdAt: { $lt: cutoff }, lastSeenAt: { $not: { $gte: cutoff } } },
    { erasing: true },
  );
  let erased = 0;
  for (const guest of await User.find({ erasing: true })) {
    try {
      await deleteUser(guest);
      erased++;
    } catch (error) {
      console.error("A guest could not be erased and will be tried again:", error);
    }
  }
  if (erased) console.log(`Erased ${erased} idle guest account${erased === 1 ? "" : "s"}`);
  return erased;
};

/** Runs now, which covers the time a sleeping server missed, and then every hour. */
export const keepErasingIdleGuests = () => {
  const run = () => eraseIdleGuests().catch((error) => console.error("Erasing idle guests failed:", error));
  run();
  setInterval(run, HOUR).unref();
};
