import { paymentWebhook } from './handler.ts';
Deno.serve(paymentWebhook((k: string) => Deno.env.get(k)));
