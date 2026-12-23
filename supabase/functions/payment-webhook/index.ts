import { paymentWebhook } from '../_shared/handlers.ts';
// @ts-ignore Deno متاح في بيئة Supabase Edge فقط
Deno.serve(paymentWebhook((k: string) => Deno.env.get(k)));
