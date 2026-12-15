import { headers } from "next/headers";
import { NONCE_HEADER } from "@/lib/csp";
import { paddleClient, returnPath } from "@/lib/paddle";
import { PaddleCheckout } from "@/features/settings/paddle-checkout";

/**
 * `/checkout`: Paddle's default payment link (plans-and-limits.md "Paddle"). The API sends the owner here with
 * `_ptxn` (the transaction it made for the chosen plan) and `return` (the billing page); Paddle.js opens the checkout
 * for the transaction, and a completed payment goes back with a notice. The token is read at request time.
 */
export default async function CheckoutPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const transaction = typeof query._ptxn === "string" && /^txn_[A-Za-z0-9]+$/.test(query._ptxn) ? query._ptxn : null;
  return <PaddleCheckout paddle={paddleClient()} nonce={nonce} transaction={transaction} back={returnPath(query.return)} />;
}
