const { withAndroidManifest, withMainApplication, withDangerousMod } = require('@expo/config-plugins')
const fs = require('node:fs'),
  path = require('node:path')
module.exports = function withSurgeWidget(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest
    manifest['uses-permission'] = manifest['uses-permission'] ?? []
    if (!manifest['uses-permission'].some((x) => x.$['android:name'] === 'android.permission.RECEIVE_BOOT_COMPLETED'))
      manifest['uses-permission'].push({ $: { 'android:name': 'android.permission.RECEIVE_BOOT_COMPLETED' } })
    const app = manifest.application[0]
    app.receiver = app.receiver ?? []
    if (!app.receiver.some((x) => x.$['android:name'] === '.SurgeWidgetProvider'))
      app.receiver.push({
        $: { 'android:name': '.SurgeWidgetProvider', 'android:exported': 'false', 'android:label': 'Skillsroom Surge' },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] }],
        'meta-data': [
          { $: { 'android:name': 'android.appwidget.provider', 'android:resource': '@xml/surge_widget_info' } },
        ],
      })
    const receiver = app.receiver.find((x) => x.$['android:name'] === '.SurgeWidgetProvider')
    receiver['intent-filter'] = receiver['intent-filter'] ?? [{ action: [] }]
    for (const name of ['android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED']) {
      if (
        !receiver['intent-filter'].some((filter) => filter.action?.some((action) => action.$['android:name'] === name))
      )
        (receiver['intent-filter'][0].action ??= []).push({ $: { 'android:name': name } })
    }
    return mod
  })
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(SurgeWidgetPackage())'))
      mod.modResults.contents = mod.modResults.contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n          add(SurgeWidgetPackage())',
      )
    return mod
  })
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const root = mod.modRequest.projectRoot,
        app = path.join(mod.modRequest.platformProjectRoot, 'app/src/main')
      for (const [name, dest] of [
        ['SurgeWidgetPackage.kt', 'java/com/skillsroom/surge'],
        ['SurgeWidgetProvider.kt', 'java/com/skillsroom/surge'],
        ['surge_widget.xml', 'res/layout'],
        ['surge_widget_info.xml', 'res/xml'],
      ]) {
        const dir = path.join(app, dest)
        fs.mkdirSync(dir, { recursive: true })
        fs.copyFileSync(path.join(root, 'native/surge-widget', name), path.join(dir, name))
      }
      return mod
    },
  ])
}
