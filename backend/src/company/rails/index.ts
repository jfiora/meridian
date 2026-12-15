import type { Rail } from "../db.js";
import { mercadoPagoRail } from "./mercadopago.js";
import { stripeRail } from "./stripe.js";
import type { PaymentRail } from "./types.js";

export const rails: Record<Rail, PaymentRail> = { mercadopago: mercadoPagoRail, stripe: stripeRail };
export const isRail = (x: string): x is Rail => Object.hasOwn(rails, x);
