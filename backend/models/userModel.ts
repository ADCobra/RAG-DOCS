import mongoose from "mongoose";
import bcrypt from "bcrypt"

interface IUser {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  password: string;
  provider: "local" | "google" | "guest";
  /** What to look for in every contract, such as "flag any notice period over 30 days". */
  rules: string[];
  /** The last request, to within a few minutes. Guests who stay away are erased. */
  lastSeenAt?: Date;
  /** A guest whose data is being removed. The account no longer works. */
  erasing?: boolean;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(password: string): Promise<boolean>;
}

const userSchema = new mongoose.Schema<IUser>({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
  },
  password: {
    type: String,
    required: function() { return (this as any).provider === "local"; },
    select: false,
  },
  provider: {
    type: String,
    enum: ["local", "google", "guest"],
    default: "local",
  },
  rules: { type: [String], default: [] },
  lastSeenAt: Date,
  erasing: Boolean,
}, {
  timestamps: true,
});
userSchema.index({ provider: 1, lastSeenAt: 1 });

userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) {
    return;
  }

  this.password = await bcrypt.hash(this.password, 10);
})

userSchema.methods.comparePassword = async function (password: string): Promise<boolean> {
  return await bcrypt.compare(password, this.password);
}


const User = mongoose.model("User", userSchema);

export type { IUser };
export default User;