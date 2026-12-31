import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.douzhangben.pindou',
  appName: '豆账本',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#f4f5f7',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
