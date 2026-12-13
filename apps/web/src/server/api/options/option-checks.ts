export const oneWord = (what: string) => (value: string) =>
  /^[^\s]+$/.test(value) ? undefined : `"${value}" is not ${what}: remove the spaces.`;
