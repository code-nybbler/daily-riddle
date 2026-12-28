/** Lower case, no accents, no leading a/an/the, letters and digits only. */
export function normalize(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/^(a|an|the)\s+/, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function isCorrect(guess, riddle) {
  const g = normalize(guess);
  return g !== '' && [riddle.answer, ...(riddle.accept ?? [])].some((a) => normalize(a) === g);
}
