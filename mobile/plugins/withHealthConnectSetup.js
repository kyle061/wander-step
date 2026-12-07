const { withAndroidManifest, withMainActivity } = require('@expo/config-plugins');

/**
 * Configures Android 13-15 Health Connect integration:
 * 1. Injects HealthConnectPermissionDelegate.setPermissionDelegate(this) into MainActivity.onCreate
 * 2. Adds Android 14+ ViewPermissionUsageActivity alias to AndroidManifest.xml
 * 3. Adds Health Connect provider package query for Android 11-13
 */
module.exports = function withHealthConnectSetup(config) {
  config = withMainActivity(config, (cfg) => {
    let contents = cfg.modResults.contents;
    const importLine = 'import dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate';

    if (!contents.includes(importLine)) {
      contents = contents.replace(
        /^(package\s+[^\n]+\n)/m,
        `$1\n${importLine}\n`
      );
    }

    if (!contents.includes('HealthConnectPermissionDelegate.setPermissionDelegate')) {
      contents = contents.replace(
        /(super\.onCreate\([^\n]*\))/,
        `$1\n    HealthConnectPermissionDelegate.setPermissionDelegate(this)`
      );
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;

    // 1. Add Health Connect provider package query
    if (!manifest.queries) manifest.queries = [{}];
    const queries = manifest.queries[0];
    if (!queries.package) queries.package = [];
    const hcPkg = 'com.google.android.apps.healthdata';
    if (!queries.package.some((p) => p.$ && p.$['android:name'] === hcPkg)) {
      queries.package.push({ $: { 'android:name': hcPkg } });
    }

    // 2. Add Android 14+ ViewPermissionUsageActivity alias
    const app = manifest.application && manifest.application[0];
    if (app) {
      if (!app['activity-alias']) app['activity-alias'] = [];
      const aliasExists = app['activity-alias'].some(
        (a) => a.$ && a.$['android:name'] === 'ViewPermissionUsageActivity'
      );
      if (!aliasExists) {
        app['activity-alias'].push({
          $: {
            'android:name': 'ViewPermissionUsageActivity',
            'android:exported': 'true',
            'android:targetActivity': '.MainActivity',
            'android:permission': 'android.permission.START_VIEW_PERMISSION_USAGE',
          },
          'intent-filter': [
            {
              action: [
                { $: { 'android:name': 'android.intent.action.VIEW_PERMISSION_USAGE' } },
              ],
              category: [
                { $: { 'android:name': 'android.intent.category.HEALTH_PERMISSIONS' } },
              ],
            },
          ],
        });
      }
    }

    return cfg;
  });

  return config;
};
