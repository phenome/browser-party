// The words in the player's language. index.html picks it before anything loads, and says it in <html lang>.
import { en, type Words } from "./en.ts";
import { ptBR } from "./pt-BR.ts";

export type { Words };
export const t: Words = globalThis.document?.documentElement.lang === "pt-BR" ? ptBR : en;
