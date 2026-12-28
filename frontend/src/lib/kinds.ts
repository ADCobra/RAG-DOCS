import { ContractKind, Side } from "@/store/types/chatTypes";

/** Names for the kinds of contract. The checks behind them are in genai/app/kinds.py. */
export const KINDS: Record<
  ContractKind,
  { label: string; sides: Record<Side, string>; usualSide: Side }
> = {
  services: {
    label: "Service agreement",
    sides: { customer: "Customer", supplier: "Supplier" },
    usualSide: "customer",
  },
  rental: {
    label: "Rental agreement",
    sides: { customer: "Tenant", supplier: "Landlord" },
    usualSide: "customer",
  },
  employment: {
    label: "Job offer or contract",
    sides: { customer: "Employer", supplier: "Employee" },
    usualSide: "supplier",
  },
  nda: {
    label: "Non-disclosure agreement",
    sides: { customer: "Receiving side", supplier: "Disclosing side" },
    usualSide: "customer",
  },
  freelance: {
    label: "Freelance contract",
    sides: { customer: "Client", supplier: "Freelancer" },
    usualSide: "supplier",
  },
};
export const DEFAULT_KIND: ContractKind = "services";
