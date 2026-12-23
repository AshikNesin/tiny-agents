declare module "*?plugins" {
  const offered: Readonly<Record<string, unknown>>;
  export = offered;
}
