# Browser tests

Runs `@dukodevs/syncline-storage-indexeddb` in real browsers: the shared storage checks, four tabs that write and sync at once against a real HTTP server, the fallbacks for old Safari, and killing the browser while it writes.

```bash
npm run build
npm run test:browsers                    # Chrome
npm run test:browsers -- chrome firefox
npm run test:browsers -- ios             # Safari in an iOS simulator (macOS)
```

Set `CHROME` or `FIREFOX` to use a browser in another place. Desktop browsers run without a window and with an empty profile that is deleted afterwards. Your own is not touched.
