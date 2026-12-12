package online.buzamedia.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.*
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.OutputStream

/**
 * Buza Media app: the live website inside a full-screen WebView.
 *  - No pull-to-refresh (and no automatic refresh). The page only reloads when you choose "Reload" in the menu.
 *  - Dark mode: Follow phone / Light / Dark (menu).
 *  - Full screen: hides the status and navigation bars (menu). Remembered.
 *  - Photo / video upload, camera, microphone, downloads (including videos saved from Video Studio).
 */
class MainActivity : AppCompatActivity() {

    private val HOME = "https://255denisjackson.github.io/255djackson_buza_media.com/index.html"
    private val HOST = "255denisjackson.github.io"

    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private lateinit var offline: LinearLayout
    private lateinit var menuBtn: ImageButton
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPerm: PermissionRequest? = null
    private val prefs by lazy { getSharedPreferences("buza", Context.MODE_PRIVATE) }
    private val saves = HashMap<String, Pair<OutputStream, Uri>>()

    override fun onCreate(savedInstanceState: Bundle?) {
        AppCompatDelegate.setDefaultNightMode(
            when (prefs.getString("theme", "system")) {
                "dark" -> AppCompatDelegate.MODE_NIGHT_YES
                "light" -> AppCompatDelegate.MODE_NIGHT_NO
                else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
            }
        )
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        root = FrameLayout(this)
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        offline = buildOffline()
        root.addView(offline, FrameLayout.LayoutParams(-1, -1))
        offline.visibility = View.GONE
        menuBtn = ImageButton(this).apply {
            setImageResource(R.drawable.ic_menu)
            setBackgroundResource(R.drawable.bg_menu)
            alpha = 0.55f
            contentDescription = "Menu"
            setOnClickListener { showMenu() }
        }
        val s = (44 * resources.displayMetrics.density).toInt()
        val m = (10 * resources.displayMetrics.density).toInt()
        root.addView(menuBtn, FrameLayout.LayoutParams(s, s, Gravity.BOTTOM or Gravity.START).apply { setMargins(m, 0, 0, m * 5) })
        setContentView(root)

        // keep content clear of the status bar / gesture bar when NOT full screen
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val full = prefs.getBoolean("full", false)
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(if (full) 0 else bars.left, if (full) 0 else bars.top, if (full) 0 else bars.right, maxOf(if (full) 0 else bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        setupWebView()
        applyFullscreen(prefs.getBoolean("full", false))
        applyWebDark()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
            }
        })

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else load(HOME)
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun setupWebView() {
        val st = web.settings
        st.javaScriptEnabled = true
        st.domStorageEnabled = true
        st.databaseEnabled = true
        st.mediaPlaybackRequiresUserGesture = false
        st.allowFileAccess = false
        st.allowContentAccess = true
        st.loadWithOverviewMode = true
        st.useWideViewPort = true
        st.setSupportZoom(false)
        st.builtInZoomControls = false
        st.cacheMode = WebSettings.LOAD_DEFAULT
        st.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        st.userAgentString = st.userAgentString + " BuzaMediaApp/1.0"
        web.overScrollMode = View.OVER_SCROLL_NEVER   // no stretch / refresh effect when you scroll past the top
        web.isVerticalScrollBarEnabled = false
        web.setBackgroundColor(ContextCompat.getColor(this, R.color.buza_bg))
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)
        web.addJavascriptInterface(Bridge(), "BuzaApp")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val u = r.url
                val scheme = u.scheme ?: ""
                if (scheme == "blob" || scheme == "data" || scheme == "about") return false
                if (scheme == "http" || scheme == "https") {
                    // site pages, Supabase and sign-in pages stay in the app; everything else opens outside
                    val h = u.host ?: ""
                    if (h == HOST || h.endsWith("supabase.co") || h.endsWith("accounts.google.com") || h.endsWith("tiktok.com") ||
                        h.endsWith("facebook.com") || h.endsWith("instagram.com")) return false
                }
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: Exception) { }
                return true
            }
            override fun onPageStarted(v: WebView, url: String, f: Bitmap?) { injectNoRefresh(v) }
            override fun onPageFinished(v: WebView, url: String) { injectNoRefresh(v); offline.visibility = View.GONE }
            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (r.isForMainFrame) offline.visibility = View.VISIBLE
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(w: WebView, cb: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                return try { startActivityForResult(p.createIntent(), 77); true }
                catch (e: Exception) { fileCallback = null; false }
            }
            override fun onPermissionRequest(req: PermissionRequest) {
                runOnUiThread {
                    val need = ArrayList<String>()
                    for (r in req.resources) {
                        if (r == PermissionRequest.RESOURCE_VIDEO_CAPTURE) need.add(Manifest.permission.CAMERA)
                        if (r == PermissionRequest.RESOURCE_AUDIO_CAPTURE) need.add(Manifest.permission.RECORD_AUDIO)
                    }
                    val missing = need.filter { ContextCompat.checkSelfPermission(this@MainActivity, it) != PackageManager.PERMISSION_GRANTED }
                    if (missing.isEmpty()) req.grant(req.resources)
                    else { pendingPerm = req; ActivityCompat.requestPermissions(this@MainActivity, missing.toTypedArray(), 78) }
                }
            }
        }
        web.setDownloadListener { url, _, cd, mime, _ ->
            val name = URLUtil.guessFileName(url, cd, mime)
            if (url.startsWith("blob:")) {
                web.evaluateJavascript(blobJs(url, name, mime ?: "application/octet-stream"), null)
            } else if (url.startsWith("http")) {
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) { }
            }
        }
    }

    // Stops Chrome's "pull down to refresh" and rubber-band effect inside the page.
    private fun injectNoRefresh(v: WebView) {
        v.evaluateJavascript(
            "(function(){if(document.getElementById('buza-nr'))return;var s=document.createElement('style');s.id='buza-nr';" +
                "s.textContent='html,body{overscroll-behavior:none!important;-webkit-tap-highlight-color:transparent}';" +
                "(document.head||document.documentElement).appendChild(s);})()", null
        )
    }

    // Reads a blob: URL in 1 MB pieces and hands it to Kotlin, which writes it to Downloads (videos can be large).
    private fun blobJs(url: String, name: String, mime: String): String {
        val id = System.nanoTime().toString()
        return """
        (function(){
          var id='$id',u=${jq(url)},n=${jq(name)},m=${jq(mime)};
          fetch(u).then(function(r){return r.blob();}).then(function(b){
            BuzaApp.begin(id,n,b.type||m);
            var CH=1048576,pos=0;
            (function next(){
              if(pos>=b.size){BuzaApp.end(id);return;}
              var fr=new FileReader();
              fr.onload=function(){BuzaApp.chunk(id,String(fr.result).split(',')[1]);pos+=CH;next();};
              fr.onerror=function(){BuzaApp.fail(id);};
              fr.readAsDataURL(b.slice(pos,pos+CH));
            })();
          }).catch(function(){BuzaApp.fail(id);});
        })();
        """.trimIndent()
    }
    private fun jq(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

    inner class Bridge {
        @JavascriptInterface fun begin(id: String, name: String, mime: String) {
            try {
                val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_")
                val cv = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safe)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    if (Build.VERSION.SDK_INT >= 29) put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/BuzaMedia")
                }
                val coll = if (mime.startsWith("video/") && Build.VERSION.SDK_INT >= 29) MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                    else if (mime.startsWith("image/") && Build.VERSION.SDK_INT >= 29) MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    else if (Build.VERSION.SDK_INT >= 29) MediaStore.Downloads.EXTERNAL_CONTENT_URI
                    else MediaStore.Files.getContentUri("external")
                if (coll != MediaStore.Files.getContentUri("external") && mime.startsWith("video/") && Build.VERSION.SDK_INT >= 29)
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/BuzaMedia")
                if (mime.startsWith("image/") && Build.VERSION.SDK_INT >= 29)
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/BuzaMedia")
                val uri = contentResolver.insert(coll, cv) ?: return
                saves[id] = Pair(contentResolver.openOutputStream(uri)!!, uri)
            } catch (e: Exception) { toast("Could not save the file.") }
        }
        @JavascriptInterface fun chunk(id: String, b64: String) { try { saves[id]?.first?.write(Base64.decode(b64, Base64.DEFAULT)) } catch (e: Exception) { } }
        @JavascriptInterface fun end(id: String) {
            val p = saves.remove(id) ?: return
            try { p.first.flush(); p.first.close() } catch (e: Exception) { }
            toast("Saved to your phone (Gallery / Downloads).")
        }
        @JavascriptInterface fun fail(id: String) {
            val p = saves.remove(id) ?: return
            try { p.first.close(); contentResolver.delete(p.second, null, null) } catch (e: Exception) { }
            toast("Could not save the file.")
        }
        @JavascriptInterface fun isApp(): Boolean = true
    }

    private fun toast(t: String) = runOnUiThread { Toast.makeText(this, t, Toast.LENGTH_LONG).show() }

    private fun load(url: String) {
        if (isOnline()) { offline.visibility = View.GONE; web.loadUrl(url) } else offline.visibility = View.VISIBLE
    }
    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return cm.activeNetworkInfo?.isConnected == true
    }

    private fun buildOffline(): LinearLayout {
        val d = resources.displayMetrics.density
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.buza_bg))
            val night = (resources.configuration.uiMode and 0x30) == 0x20
            val tx = TextView(this@MainActivity).apply {
                text = "No internet connection"; textSize = 20f; gravity = Gravity.CENTER
                setTextColor(if (night) 0xFFFFFFFF.toInt() else 0xFF111111.toInt())
            }
            val sub = TextView(this@MainActivity).apply {
                text = "Check your data or Wi-Fi, then tap Try again."; textSize = 14f; gravity = Gravity.CENTER
                setTextColor(if (night) 0xFFAAAAAA.toInt() else 0xFF555555.toInt()); setPadding(0, (8 * d).toInt(), 0, (20 * d).toInt())
            }
            val bt = android.widget.Button(this@MainActivity).apply { text = "Try again"; setOnClickListener { load(HOME) } }
            addView(tx); addView(sub); addView(bt)
        }
    }

    private fun showMenu() {
        val full = prefs.getBoolean("full", false)
        val theme = prefs.getString("theme", "system")
        val items = arrayOf(
            "Reload page",
            if (full) "Full screen: ON  (tap to turn off)" else "Full screen: OFF  (tap to turn on)",
            "Theme: " + when (theme) { "dark" -> "Dark"; "light" -> "Light"; else -> "Follow phone" } + "  (tap to change)",
            "Go to home page",
            "Open in browser"
        )
        AlertDialog.Builder(this).setTitle("Buza Media").setItems(items) { _, i ->
            when (i) {
                0 -> web.reload()
                1 -> { val n = !full; prefs.edit().putBoolean("full", n).apply(); applyFullscreen(n) }
                2 -> {
                    val next = when (theme) { "system" -> "dark"; "dark" -> "light"; else -> "system" }
                    prefs.edit().putString("theme", next).apply()
                    AppCompatDelegate.setDefaultNightMode(
                        when (next) { "dark" -> AppCompatDelegate.MODE_NIGHT_YES; "light" -> AppCompatDelegate.MODE_NIGHT_NO; else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM }
                    )
                }
                3 -> load(HOME)
                4 -> try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(web.url ?: HOME))) } catch (e: Exception) { }
            }
        }.show()
    }

    private fun applyFullscreen(on: Boolean) {
        val c = WindowInsetsControllerCompat(window, window.decorView)
        if (on) {
            c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            c.hide(WindowInsetsCompat.Type.systemBars())
        } else c.show(WindowInsetsCompat.Type.systemBars())
        ViewCompat.requestApplyInsets(root)
    }

    private fun applyWebDark() {
        val night = (resources.configuration.uiMode and 0x30) == 0x20
        val c = WindowInsetsControllerCompat(window, window.decorView)
        c.isAppearanceLightStatusBars = !night
        c.isAppearanceLightNavigationBars = !night
        // The site has its own dark mode; ask the WebView to report the phone/app theme to it.
        if (Build.VERSION.SDK_INT >= 33 && WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(web.settings, false)
        } else if (Build.VERSION.SDK_INT >= 29 && WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            @Suppress("DEPRECATION")
            WebSettingsCompat.setForceDark(web.settings, if (night) WebSettingsCompat.FORCE_DARK_ON else WebSettingsCompat.FORCE_DARK_OFF)
            if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK_STRATEGY)) {
                @Suppress("DEPRECATION")
                WebSettingsCompat.setForceDarkStrategy(web.settings, WebSettingsCompat.DARK_STRATEGY_PREFER_WEB_THEME_OVER_USER_AGENT_DARKENING)
            }
        }
        web.setBackgroundColor(ContextCompat.getColor(this, R.color.buza_bg))
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        applyWebDark()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == 77) {
            fileCallback?.onReceiveValue(if (resultCode == RESULT_OK) WebChromeClient.FileChooserParams.parseResult(resultCode, data) else null)
            fileCallback = null
        } else {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
        }
    }

    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(code, perms, res)
        if (code == 78) {
            val r = pendingPerm; pendingPerm = null
            if (r != null) { if (res.isNotEmpty() && res.all { it == PackageManager.PERMISSION_GRANTED }) r.grant(r.resources) else r.deny() }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }
    override fun onPause() { super.onPause(); web.onPause(); CookieManager.getInstance().flush() }
    override fun onResume() { super.onResume(); web.onResume() }
    override fun onDestroy() { (web.parent as? ViewGroup)?.removeView(web); web.destroy(); super.onDestroy() }
}
