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
- **No pull-to-refresh and no auto-refresh.** Scrolling to the top never reloads the page. Reload only with the menu.
- **Dark mode**: menu → Theme (Follow phone / Dark / Light). The site's own dark theme follows it.
- **Full screen**: menu → Full screen. Hides the status and navigation bars (swipe from the edge to peek). Remembered.
- Menu = the small round gear button at the bottom-left (Reload, Full screen, Theme, Home, Open in browser).
- Upload photos / videos, camera and microphone for Video Studio.
- **Videos and pictures saved from Video Studio** go to Movies/BuzaMedia or Pictures/BuzaMedia on the phone (Gallery).
- Back button goes back in the site, then closes the app. A "No internet" screen with Try again.
- Android 10 or newer.

## Change the web address or app name
- Address: `HOME` and `HOST` at the top of `app/src/main/java/online/buzamedia/app/MainActivity.kt`.
- Name: `app/src/main/res/values/strings.xml`. Icon: `app/src/main/res/drawable/ic_launcher_*.xml` (or right-click `res` → New → Image Asset).
