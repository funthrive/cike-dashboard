import { useSyncExternalStore } from 'react';
import { localeSnapshot, subscribeLanguage, uiLanguage } from './locale';

// Subscribe to the effective language, including a system setting change.
// A preference change does not remount pages or touch authenticated data.
export const useUiLanguage = () => useSyncExternalStore(subscribeLanguage, uiLanguage, () => 'en');
export const useLanguageChoice = () => useSyncExternalStore(subscribeLanguage, localeSnapshot, () => 'system');
