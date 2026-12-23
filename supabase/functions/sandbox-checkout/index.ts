import { sandboxCheckout } from '../_shared/handlers.ts';
Deno.serve(sandboxCheckout((k: string) => Deno.env.get(k)));
