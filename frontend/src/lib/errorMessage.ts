import { isAxiosError } from "axios";

/** What the server said went wrong, or a general message. */
export const errorMessage = (error: unknown): string =>
  (isAxiosError(error) && error.response?.data?.message) ||
  "That did not work. Please try again.";
