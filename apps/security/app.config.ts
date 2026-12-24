import type { ExpoConfig } from 'expo/config';
// تطبيق مستقل لحراس البوابات. معرّف EAS يُضاف بعد إنشاء المشروع في حساب المالك (EAS_SECURITY_PROJECT_ID أو هنا).
const projectId = process.env.EAS_SECURITY_PROJECT_ID ?? '';
const config: ExpoConfig = {
  name: 'أمن مدينة الغدير', slug: 'alghadeer-security', owner: 'mahmoodkawane', scheme: 'alghadeer-security', version: '1.0.0', orientation: 'portrait', icon: './assets/icon.png', userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: 'com.alghadeer.security', supportsTablet: true, infoPlist: { ITSAppUsesNonExemptEncryption: false, CFBundleDevelopmentRegion: 'ar' } },
  android: { package: 'com.alghadeer.security', versionCode: 1, allowBackup: false, permissions: ['android.permission.CAMERA'], blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.RECORD_AUDIO'], adaptiveIcon: { foregroundImage: './assets/adaptive.png', backgroundColor: '#0B1F33' } },
  web: { bundler: 'metro', output: 'single' },
  extra: { supportsRTL: true, forcesRTL: true, ...(projectId ? { eas: { projectId } } : {}) },
  plugins: ['expo-router', 'expo-font', ['expo-localization', { supportsRTL: true, forcesRTL: true }], ['expo-splash-screen', { image: './assets/adaptive.png', backgroundColor: '#0B1F33', imageWidth: 220 }], 'expo-secure-store', ['expo-camera', { cameraPermission: 'لمسح رمز QR الخاص بتصاريح الزوار.', recordAudioAndroid: false }], ['expo-notifications', { color: '#0B1F33' }]],
  experiments: { typedRoutes: false },
};
export default config;
