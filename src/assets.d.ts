// An imported .svg file is its text: esbuild's text loader in the build, a plugin in vitest.
declare module "*.svg" {
  const text: string;
  export default text;
}
