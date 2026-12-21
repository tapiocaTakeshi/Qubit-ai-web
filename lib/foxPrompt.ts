// Shared by the server (llama-server) and browser (WebAssembly) paths.
// Qubit Fox was trained on documents that start with `<bof><s>`; BOS is not added automatically.
const PREFIX = "<bof><s>";
// Users must not be able to inject control tokens into the prompt.
const SPECIAL_TOKENS = /<\/?(?:bof|eof|s|unk|pad)>/gi;

export function buildFoxPrompt(text: string) {
  return PREFIX + text.replace(SPECIAL_TOKENS, "");
}
