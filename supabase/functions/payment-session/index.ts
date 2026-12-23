import { paymentSession } from '../_shared/handlers.ts';
// @ts-ignore Deno متاح في بيئة Supabase Edge فقط
Deno.serve(paymentSession((k: string) => Deno.env.get(k)));
