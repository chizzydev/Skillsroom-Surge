const fs = require('node:fs')
const path = require('node:path')
const base = require('./app.json').expo
module.exports = () => {
  const development = process.env.APP_VARIANT === 'development'
  const services =
    process.env.SURGE_GOOGLE_SERVICES_FILE ||
    path.join(__dirname, '.local', development ? 'google-services.dev.json' : 'google-services.production.json')
  return {
    expo: {
      ...base,
      name: development ? 'Skillsroom Surge Dev' : base.name,
      scheme: development ? 'skillsroom-surge' : 'skillsroom-surge-championship',
      version: '1.0.0',
      android: {
        ...base.android,
        package: development ? 'com.skillsroom.surge.dev' : 'com.skillsroom.surge.championship',
        ...(fs.existsSync(services) ? { googleServicesFile: services } : {}),
      },
      extra: { ...base.extra, appVariant: development ? 'development' : 'production' },
      plugins: [...base.plugins, './plugins/withSurgeWidget.cjs'],
    },
  }
}
