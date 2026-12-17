/** App version, injected from package.json by Vite (`define` in vite.config.ts). */
export function getAppVersion(): string {
  return __APP_VERSION__;
}

/** Build timestamp, injected by Vite (`define` in vite.config.ts). */
export function getBuildDate(): string {
  return __BUILD_DATE__;
}
