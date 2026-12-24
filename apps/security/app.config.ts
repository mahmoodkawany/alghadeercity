import type { ExpoConfig } from 'expo/config';
const config: ExpoConfig = {
  name: 'أمن مدينة الغدير', slug: 'alghadeer-security', scheme: 'alghadeer-security', version: '0.1.0', orientation: 'portrait', icon: './assets/icon.png', userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: 'com.alghadeer.security', supportsTablet: true, infoPlist: { CFBundleDevelopmentRegion: 'ar' } },
  android: { package: 'com.alghadeer.security', allowBackup: false, adaptiveIcon: { foregroundImage: './assets/adaptive.png', backgroundColor: '#102D49' }, blockedPermissions: ['android.permission.RECORD_AUDIO'] },
  plugins: ['expo-router','expo-secure-store',['expo-camera',{cameraPermission:'لمسح تصاريح الزوار عند البوابة',recordAudioAndroid:false}], ['expo-localization',{ supportsRTL:true,forcesRTL:true }], ['expo-notifications',{color:'#102D49'}], ['expo-splash-screen',{image:'./assets/adaptive.png',backgroundColor:'#102D49',imageWidth:170}]],
  extra: { supportsRTL:true,forcesRTL:true }
};
export default config;
