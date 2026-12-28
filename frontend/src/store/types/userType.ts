interface UserState {
  _id: string;
  name: string;
  email: string;
  provider: "local" | "google" | "guest";
  /** Only for guests: how many hours after the last visit everything is erased. */
  keptHours?: number;
}

export type { UserState };