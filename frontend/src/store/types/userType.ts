interface UserState {
  _id: string;
  name: string;
  email: string;
  provider: "local" | "google" | "guest";
}

export type { UserState };