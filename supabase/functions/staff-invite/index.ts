import { staffInvite } from './handler.ts';
Deno.serve(staffInvite((k: string) => Deno.env.get(k)));
