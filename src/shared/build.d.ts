// Provided by tooling/build.mjs.
declare module 'ext:version' {
  /** Hash of the compiled code. A different value on disk makes the extension reload itself. */
  export const codeVersion: string;
  export const reloadEnabled: boolean;
}

declare const __DEV_RELOAD_ENABLED__: boolean;
declare const __DEV_RELOAD_PORT__: number;
declare const __DEV_RELOAD_TABS__: 'focused' | 'all' | 'off';

// Stylesheets imported by a page entry are bundled into <page>.bundle.css.
declare module '*.css';
