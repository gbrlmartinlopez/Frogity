// Only in the build made for the Android check (VITE_ANDROID_CHECK=1): lets scripts/android/check.cjs reach the app's own modules.
export async function hooks() {
  const [store, db, lib, neural, voice, lookup, dicts, dom, ai, tts, chooser, native] = await Promise.all([
    import('./store'), import('./db'), import('./library'), import('./neural'), import('./voiceNative'), import('./lookup'),
    import('./dicts'), import('../reader/dom'), import('./ai'), import('./tts'), import('../ui/VoiceChooser'), import('./native'),
  ]);
  return { store, db, lib, neural, voice, lookup, dicts, dom, ai, tts, chooser, native };
}
