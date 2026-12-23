import { sandboxCheckout } from '../_shared/handlers.ts';
// @ts-ignore Deno متاح في بيئة Supabase Edge فقط
Deno.serve(sandboxCheckout((k: string) => Deno.env.get(k)));
