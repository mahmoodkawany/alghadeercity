import { pushDispatch } from '../_shared/handlers.ts';
Deno.serve(pushDispatch((k: string) => Deno.env.get(k)));
