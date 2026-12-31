// The type check finds words that are missing. This finds the ones that were left in English.
import { expect, test } from "bun:test";
import { en } from "../../src/words/en.ts";
import { ptBR } from "../../src/words/pt-BR.ts";

/** Every text, by its place. A function gives what it says for some numbers. */
function texts(words: unknown, at = ""): [string, string][] {
  if (typeof words === "string") return [[at, words]];
  if (typeof words === "function") return [0, 1, 2].map(n => [`${at}(${n})`, words(n, 4)]);
  return Object.entries(words as object).flatMap(([key, inside]) => texts(inside, at ? `${at}.${key}` : key));
}

test("everything is in Portuguese", () => {
  const english = new Map(texts(en)), portuguese = texts(ptBR);
  expect(portuguese.map(([at]) => at)).toEqual([...english.keys()]);
  expect(portuguese.filter(([at, words]) => !words.trim() || words === english.get(at)).map(([at]) => at)).toEqual(["title"]);
});
