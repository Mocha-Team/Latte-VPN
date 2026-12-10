const { withAndroidManifest, withAppBuildGradle } = require("expo/config-plugins");

const PERMISSIONS = [
  "android.permission.INTERNET",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  "android.permission.POST_NOTIFICATIONS",
];

const SERVICE_NAME = "app.lattevpn.wireguard.LatteMonitorService";
const SUBTYPE_PROPERTY = "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE";
const DESUGAR_DEPENDENCY = "com.android.tools:desugar_jdk_libs:2.1.5";

function withMonitorManifest(config) {
  return withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const present = new Set((manifest["uses-permission"] ?? []).map((p) => p.$["android:name"]));
    manifest["uses-permission"] = [
      ...(manifest["uses-permission"] ?? []),
      ...PERMISSIONS.filter((name) => !present.has(name)).map((name) => ({ $: { "android:name": name } })),
    ];

    const application = manifest.application[0];
    const services = (application.service ?? []).filter((s) => s.$["android:name"] !== SERVICE_NAME);
    services.push({
      $: {
        "android:name": SERVICE_NAME,
        "android:exported": "false",
        "android:foregroundServiceType": "specialUse",
      },
      property: [{ $: { "android:name": SUBTYPE_PROPERTY, "android:value": "vpn_monitor" } }],
    });
    application.service = services;
    return mod;
  });
}

function withDesugaring(config) {
  return withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes("coreLibraryDesugaringEnabled")) {
      contents = contents.replace(/^android \{/m, "android {\n    compileOptions {\n        coreLibraryDesugaringEnabled true\n    }\n");
    }
    if (!contents.includes(DESUGAR_DEPENDENCY)) {
      contents = contents.replace(/^dependencies \{/m, `dependencies {\n    coreLibraryDesugaring '${DESUGAR_DEPENDENCY}'`);
    }
    mod.modResults.contents = contents;
    return mod;
  });
}

module.exports = (config) => withDesugaring(withMonitorManifest(config));
