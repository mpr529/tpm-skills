// @workiva/pnpm-plugin-config assigns minimumReleaseAge: 5760 (4 days) with
// Object.assign, so pnpm-workspace.yaml cannot raise it. pnpm runs this repo
// hook after the plugin's, which lets the 7 day dependency cooldown win.
export const MINIMUM_RELEASE_AGE_MINUTES = 7 * 24 * 60;

export const hooks = {
  updateConfig(config) {
    config.minimumReleaseAge = MINIMUM_RELEASE_AGE_MINUTES;
    return config;
  },
};
