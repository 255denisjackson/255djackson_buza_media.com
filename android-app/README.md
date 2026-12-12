# Buza Media – Android app

The Buza Media website (https://255denisjackson.github.io/255djackson_buza_media.com/) as a real Android app.
It is a native Android Studio project (Kotlin + WebView). It always shows the latest version of the site, so you do
NOT need to rebuild the app when the website changes.

## Build the APK (Android Studio)
1. Install Android Studio (free) on a computer.
2. **File → Open…** and choose this `android-app` folder. Wait for "Gradle sync" to finish (needs internet the first time).
3. **Build → Build Bundle(s) / APK(s) → Build APK(s)**. When it finishes click **locate**: `app/build/outputs/apk/debug/app-debug.apk`.
4. Send the APK to the phone and install it (allow "install unknown apps" if asked).
   For the Play Store use **Build → Generate Signed Bundle / APK**.

## What is inside
- Always dark theme, normal (not full) screen, no menu button.
- **No pull-to-refresh and no auto-refresh.** The page only reloads by itself when the internet comes back after a "No internet" screen.
- **Works in the background:** a small "Running in the background" notification keeps the app alive while you leave it in Recents, so saving a video does not get stuck. Allow notifications when asked.
- Upload photos / videos, camera and microphone for Video Studio; saved videos and pictures go to Movies/BuzaMedia or Pictures/BuzaMedia.
- Back button goes back in the site, then closes the app.
- Android 10 or newer.

## Change the web address or app name
- Address: `HOME` and `HOST` at the top of `app/src/main/java/online/buzamedia/app/MainActivity.kt`.
- Name: `app/src/main/res/values/strings.xml`. Icon: the Buza Media logo, `app/src/main/res/mipmap-*/ic_launcher_foreground.png` (or right-click `res` → New → Image Asset).
