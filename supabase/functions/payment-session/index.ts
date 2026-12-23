import { paymentSession } from './handler.ts';
Deno.serve(paymentSession((k: string) => Deno.env.get(k)));
