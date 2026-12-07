const { withAndroidManifest } = require('@expo/config-plugins');

const TARGET_PACKAGES = [
  'com.autonavi.minimap', // 高德地图
  'com.xingin.xhs',       // 小红书
  'com.dianping.v1',      // 大众点评
];

const TARGET_SCHEMES = ['amapuri', 'xhsdiscover', 'dianping'];

/**
 * Adds Android 11+ <queries> entries for 高德地图, 小红书, and 大众点评
 * so Linking.openURL reliably launches these apps on Android 11-15.
 */
module.exports = function withAmapQueries(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest.queries) {
      manifest.queries = [{}];
    }
    const queries = manifest.queries[0];

    if (!queries.package) {
      queries.package = [];
    }
    for (const pkg of TARGET_PACKAGES) {
      const exists = queries.package.some((p) => p.$ && p.$['android:name'] === pkg);
      if (!exists) {
        queries.package.push({ $: { 'android:name': pkg } });
      }
    }

    if (!queries.intent) {
      queries.intent = [];
    }
    for (const scheme of TARGET_SCHEMES) {
      const exists = queries.intent.some(
        (i) => i.data && i.data.some((d) => d.$ && d.$['android:scheme'] === scheme)
      );
      if (!exists) {
        queries.intent.push({
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          data: [{ $: { 'android:scheme': scheme } }],
        });
      }
    }

    return cfg;
  });
};
