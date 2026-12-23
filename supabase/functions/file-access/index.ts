import { fileAccess } from './handler.ts';
Deno.serve(fileAccess((k: string) => Deno.env.get(k)));
