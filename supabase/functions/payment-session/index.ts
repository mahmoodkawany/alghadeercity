import { paymentSession } from '../_shared/handlers.ts';
Deno.serve(paymentSession((k: string) => Deno.env.get(k)));
