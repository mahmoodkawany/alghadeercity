import { staffInvite } from '../_shared/handlers.ts';
Deno.serve(staffInvite((k: string) => Deno.env.get(k)));
