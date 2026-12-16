export interface DeviceRegistrationRecord {
  deviceId: string;
  platform: 'web-pwa' | 'web-browser' | 'android-native' | 'huawei-native' | 'ios-native';
  notificationsEnabled: boolean;
  registeredAtIso: string;
  lastSeenAtIso: string;
}
