interface ImportMetaEnv {
  readonly VITE_GITHUB_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.css?inline" {
  const css: string;
  export default css;
}

declare module "*.css" {
  const css: string;
  export default css;
}
