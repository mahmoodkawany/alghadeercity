import { sandboxCheckout } from './handler.ts';
Deno.serve(sandboxCheckout((k: string) => Deno.env.get(k)));
