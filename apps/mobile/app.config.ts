import type { ExpoConfig } from 'expo/config';
const config: ExpoConfig = {
  name: 'مدينة الغدير', slug: 'alghadeer', owner: 'mahmoodkawane', scheme: 'alghadeer', version: '0.1.1', orientation: 'portrait', icon: './assets/icon.png', userInterfaceStyle: 'light',
  ios: { bundleIdentifier: 'iq.alghadeer.city', supportsTablet: true, infoPlist: { ITSAppUsesNonExemptEncryption: false, CFBundleDevelopmentRegion: 'ar' } },
  android: { package: 'iq.alghadeer.city', versionCode: 2, allowBackup: false, blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'], adaptiveIcon: { foregroundImage: './assets/adaptive.png', backgroundColor: '#102D49' } },
  web: { bundler: 'metro', output: 'single' },
  extra: { supportsRTL: true, forcesRTL: true, eas: { projectId: 'cb7bc90e-29ec-485a-a552-f3f7de8f8e04' } },
  plugins: ['expo-router', 'expo-font', ['expo-localization', { supportsRTL: true, forcesRTL: true }], ['expo-splash-screen', { image: './assets/adaptive.png', backgroundColor: '#102D49', imageWidth: 200 }], 'expo-secure-store', '@maplibre/maplibre-react-native', ['expo-notifications', { color: '#102D49' }],
    ['expo-image-picker', { cameraPermission: 'لتصوير المستمسكات المطلوبة للحجز.', photosPermission: 'لاختيار صور المستمسكات المطلوبة للحجز.', microphonePermission: false }]],
  experiments: { typedRoutes: false },
};
export default config;
