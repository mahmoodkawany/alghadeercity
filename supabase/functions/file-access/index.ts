import { fileAccess } from '../_shared/handlers.ts';
// @ts-ignore Deno متاح في بيئة Supabase Edge فقط
Deno.serve(fileAccess((k: string) => Deno.env.get(k)));
