# {{appName}}

An offline-first customer support app, made with [Airgap](https://github.com/xmpuspus/airgap) from the
`{{template}}` template.

## Run the app

Install Node.js 22.18 or newer and these tools for the platform that you use. React Native does not
support Node 23, 24.0 to 24.2, or 25.

- Android: JDK 17, Android SDK 37 with NDK 28.2.13676358, and an emulator or a phone with USB debugging.
- iOS: a Mac with Xcode 26 or newer and CocoaPods.

```bash
npm install
npm run android
```

For iOS, run these commands instead.

```bash
npm install && bundle install
cd ios && bundle exec pod install && cd ..
npm run ios
```

Choose **Try Offline Demo** and tap a question. The demo runs on the device, without a model file or a
server.

## Replace the sample content

1. Edit `airgap.config.json` to change the name, colors, hotline, and suggested questions.
2. Import your own documents and remove the samples.

   ```bash
   npm run kb:import -- help.md prices.csv --replace
   ```

3. Run the checks.

   ```bash
   npm test
   npm run kb:validate
   ```

[`CUSTOMIZATION.md`](CUSTOMIZATION.md) covers every setting. [`docs/kb-studio.md`](docs/kb-studio.md)
covers document import. [`DEPLOYMENT.md`](DEPLOYMENT.md) covers signing and release.

Replace the sample brand, prices, and policies before customers use the app.
