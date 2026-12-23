import { pushDispatch } from '../_shared/handlers.ts';
// @ts-ignore Deno متاح في بيئة Supabase Edge فقط
Deno.serve(pushDispatch((k: string) => Deno.env.get(k)));
