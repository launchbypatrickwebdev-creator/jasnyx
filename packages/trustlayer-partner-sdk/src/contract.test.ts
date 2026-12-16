/**
 * Lightweight contract tests — no network.
 * Ensures SDK shapes match Partner Ax API expectations.
 */
import type {
  CreateDealInput,
  CreateCryptoSessionInput,
  Deal,
  AxLegInput,
} from "./index.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const legA: AxLegInput = {
  leg_index: 0,
  party_role: "buyer",
  asset_code: "USDC",
  amount: "100",
};
const legB: AxLegInput = {
  leg_index: 1,
  party_role: "seller",
  asset_code: "SOL",
  amount: "0.75",
};

const axCreate: CreateDealInput = {
  external_id: "ax_contract_1",
  title: "Contract Ax",
  settlement_adapter: "solana_ax",
  buyer: { external_id: "b" },
  seller: { external_id: "s" },
  legs: [legA, legB],
  amount: legA.amount,
  asset_code: legA.asset_code,
};

assert(axCreate.legs?.length === 2, "Ax create needs 2 legs");
assert(axCreate.settlement_adapter === "solana_ax", "adapter");

const fundSession: CreateCryptoSessionInput = {
  deal_id: "00000000-0000-4000-8000-000000000001",
  action: "fund",
  leg_index: 0,
};
assert(fundSession.leg_index === 0, "fund leg");

const oneLeg: CreateDealInput = {
  external_id: "escrow_1",
  title: "One leg",
  amount: "25",
  asset_code: "USDC",
  settlement_adapter: "solana_escrow",
  buyer: { external_id: "b" },
  seller: { external_id: "s" },
};
assert(!oneLeg.legs, "1-leg has no legs");

// Serialized deal must allow legs[]
const sampleDeal = {
  id: "x",
  external_id: "e",
  title: "t",
  description: null,
  amount: "100",
  currency: "USDC",
  asset_code: "USDC",
  rail: "crypto",
  settlement_adapter: "solana_ax",
  status: "awaiting_payment",
  escrow_type: "one_time",
  created_at: "",
  updated_at: "",
  milestones: [],
  legs: [
    {
      leg_index: 0,
      party_role: "buyer",
      asset_code: "USDC",
      amount: "100",
    },
    {
      leg_index: 1,
      party_role: "seller",
      asset_code: "SOL",
      amount: "0.75",
    },
  ],
  settlements: [],
} satisfies Deal;

assert(sampleDeal.legs?.length === 2, "deal legs");
console.log("contract tests passed");
