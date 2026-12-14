# Native tests

Runs `@dukodevs/syncline-storage-sqlite` in a real React Native app. The script generates the app outside this repo, installs the packages as npm would, makes a release build, runs the shared storage checks on the device, and kills the app while it writes.

```bash
npm run build
npm run test:native -- ios
npm run test:native -- android                  # with an emulator or phone connected
npm run test:native -- android --op-sqlite      # also the op-sqlite recipe
npm run test:native -- android --rn 0.76.9      # another React Native version
```

The first run takes 10 minutes or more. The app stays in your temp folder (`--dir` to choose another) and makes the next runs faster.

On Android, Gradle may download the NDK version that React Native asks for (about 3 GB) into your Android SDK. To keep your SDK as it is, point `ANDROID_HOME` at another one.

`recipes/` has storage for other SQLite libraries, ready to copy into an app.
