/**
 * Coffee donation through Google Play Billing (native BillingPlugin in the Android app).
 * The product id must match the in-app product created in the Play Console.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

export const COFFEE_PRODUCT_ID = 'coffee';

export type PurchaseStatus = 'purchased' | 'pending' | 'cancelled';

interface BillingPlugin {
  purchase(options: { productId: string }): Promise<{ status: PurchaseStatus }>;
}

const Billing = registerPlugin<BillingPlugin>('Billing');

/** Play Billing exists only inside the Android app. */
export const canDonate = () => Capacitor.getPlatform() === 'android';

export async function buyCoffee(): Promise<PurchaseStatus> {
  const { status } = await Billing.purchase({ productId: COFFEE_PRODUCT_ID });
  return status;
}
