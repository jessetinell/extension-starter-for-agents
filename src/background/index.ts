import { initFeatureSettings } from './feature-settings';
import { startDevReload } from './dev-reload';

initFeatureSettings();

// Development builds listen for `npm run build` and apply it. Release builds drop this branch and its code.
if (__DEV_RELOAD_ENABLED__) startDevReload();

// Your background logic goes here: work that needs extension privileges, such as cross-origin
// requests, context menus or alarms. Content features reach it with chrome.runtime.sendMessage.
