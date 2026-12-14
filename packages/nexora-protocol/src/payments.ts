/**
 * Payment contracts for NEXORA — provider-agnostic.
 * A payment is only `succeeded` after trusted server-side verification (webhook / provider API).
 * Never trust a frontend redirect alone. Provider "SaaS" identity TBD before wiring endpoints.
 */

export const PAYMENT_PURPOSES = [
  "reservation_deposit",
  "reservation_full",
  "order_full",
  "establishment_subscription",
  "subscription_renewal",
  "refund",
] as const;

export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

export const PAYMENT_POLICIES = [
  "full",
  "fixed_deposit",
  "percent_deposit",
  "pay_on_arrival",
  "pay_on_delivery",
  "pay_at_establishment",
] as const;

export type PaymentPolicy = (typeof PAYMENT_POLICIES)[number];

export const PAYMENT_STATUSES = [
  "draft",
  "pending",
  "processing",
  "succeeded",
  "failed",
  "cancelled",
  "refunded",
  "partially_refunded",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type PaymentIntent = {
  id: string;
  purpose: PaymentPurpose;
  policy: PaymentPolicy;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  customerId: string;
  establishmentId: string | null;
  referenceType: "reservation" | "order" | "subscription" | "other";
  referenceId: string;
  provider: string | null;
  providerPaymentId: string | null;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
};

export type PaymentProvider = {
  id: string;
  createIntent(input: {
    intent: Omit<PaymentIntent, "id" | "status" | "provider" | "providerPaymentId" | "createdAt" | "updatedAt">;
  }): Promise<{ ok: true; providerPaymentId: string; checkoutUrl?: string } | { ok: false; reason: string }>;
  verifyWebhook(input: { headers: Record<string, string>; rawBody: string }): Promise<
    { ok: true; providerPaymentId: string; status: PaymentStatus } | { ok: false; reason: string }
  >;
};

/** Only server verification may move an intent to succeeded. */
export function canMarkSucceeded(from: PaymentStatus): boolean {
  return from === "pending" || from === "processing";
}
