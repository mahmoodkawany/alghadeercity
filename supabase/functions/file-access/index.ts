import { fileAccess } from '../_shared/handlers.ts';
Deno.serve(fileAccess((k: string) => Deno.env.get(k)));
