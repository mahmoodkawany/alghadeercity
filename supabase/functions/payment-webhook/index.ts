import { paymentWebhook } from '../_shared/handlers.ts';
Deno.serve(paymentWebhook((k: string) => Deno.env.get(k)));
