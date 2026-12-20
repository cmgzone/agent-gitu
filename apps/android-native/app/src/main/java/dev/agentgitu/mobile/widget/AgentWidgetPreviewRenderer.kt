package dev.agentgitu.mobile.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.WebView
import android.webkit.WebViewClient
import dev.agentgitu.mobile.data.model.AgentWidgetCard
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * Paints HTML app panels offscreen into cached bitmaps so the home-screen
 * widget can show what the app actually looks like. RemoteViews cannot host a
 * WebView, so this is the only way to get real HTML pixels onto the widget.
 */
internal object AgentWidgetPreviewRenderer {
    private const val DIR = "agent_widget_previews"
    private const val MAX_PREVIEWS = 2
    private const val REFRESH_MS = 10 * 60 * 1000L
    private const val WIDTH = 600
    private const val HEIGHT = 400

    private val handler = Handler(Looper.getMainLooper())
    private val rendering = ConcurrentHashMap.newKeySet<String>()
    private val bitmapCache = ConcurrentHashMap<String, Bitmap>()

    fun cachedBitmap(context: Context, widgetId: String): Bitmap? {
        bitmapCache[widgetId]?.let { return it }
        val file = fileFor(context, widgetId)
        if (!file.exists()) return null
        val bitmap = runCatching { BitmapFactory.decodeFile(file.absolutePath) }.getOrNull() ?: return null
        if (bitmapCache.size > 8) bitmapCache.clear()
        bitmapCache[widgetId] = bitmap
        return bitmap
    }

    /**
     * Fetches each app panel's HTML and saved state, then renders it on the
     * main thread. Called from the widget sync worker, throttled per panel.
     */
    fun refresh(context: Context, widgets: List<AgentWidgetCard>) {
        val targets = widgets
            .filter { it.kind.equals("app", ignoreCase = true) }
            .take(MAX_PREVIEWS)
            .filter { card ->
                if (rendering.contains(card.id)) return@filter false
                val file = fileFor(context, card.id)
                !file.exists() || System.currentTimeMillis() - file.lastModified() > REFRESH_MS
            }
        for (card in targets) {
            val html = runCatching { AgentWidgetUpdater.fetchWidgetHtml(context, card.id) }.getOrNull() ?: continue
            val state = runCatching { AgentWidgetUpdater.fetchWidgetState(context, card.id) }.getOrNull() ?: "{}"
            if (!rendering.add(card.id)) continue
            handler.post { render(context.applicationContext, card.id, html, state) }
        }
    }

    private fun render(context: Context, widgetId: String, html: String, state: String) {
        val webView = WebView(context)
        var attempts = 0
        var saved = false
        var watchdog: Runnable? = null

        fun finish() {
            watchdog?.let { handler.removeCallbacks(it) }
            if (!saved) {
                // Never keep a blank frame; the widget falls back to text rows.
                runCatching { fileFor(context, widgetId).delete() }
                bitmapCache.remove(widgetId)
                runCatching { AgentWidgetUpdater.renderAll(context) }
            }
            runCatching {
                webView.stopLoading()
                webView.loadUrl("about:blank")
                webView.destroy()
            }
            rendering.remove(widgetId)
        }

        watchdog = Runnable { finish() }

        fun attempt() {
            attempts += 1
            val bitmap = runCatching { draw(webView) }.getOrNull()
            if (bitmap != null && hasContent(bitmap)) {
                runCatching {
                    fileFor(context, widgetId).outputStream().use { out ->
                        if (bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)) {
                            bitmapCache[widgetId] = bitmap
                            saved = true
                        }
                    }
                }
                AgentWidgetUpdater.renderAll(context)
                finish()
                return
            }
            if (attempts < 4) handler.postDelayed({ attempt() }, 1_300) else finish()
        }

        try {
            webView.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = false
                allowFileAccess = false
                allowContentAccess = false
                blockNetworkLoads = true
            }
            // WebView paints into a software canvas more reliably than a
            // hardware layer when it is not attached to a window.
            webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
            webView.measure(
                View.MeasureSpec.makeMeasureSpec(WIDTH, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(HEIGHT, View.MeasureSpec.EXACTLY),
            )
            webView.layout(0, 0, WIDTH, HEIGHT)
            webView.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String?) {
                    view.resumeTimers()
                    handler.postDelayed({ attempt() }, 1_200)
                }
            }
            watchdog?.let { handler.postDelayed(it, 10_000) }
            webView.loadDataWithBaseURL(null, withPreviewStub(html, state), "text/html", "utf-8", null)
        } catch (_: Throwable) {
            finish()
        }
    }

    private fun draw(webView: WebView): Bitmap {
        val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
        webView.draw(Canvas(bitmap))
        return bitmap
    }

    /** A page that only painted its background is not worth caching. */
    private fun hasContent(bitmap: Bitmap): Boolean {
        val first = bitmap.getPixel(4, 4)
        var y = 4
        while (y < bitmap.height) {
            var x = 4
            while (x < bitmap.width) {
                if (bitmap.getPixel(x, y) != first) return true
                x += 24
            }
            y += 24
        }
        return false
    }

    private fun fileFor(context: Context, widgetId: String): File {
        val dir = File(context.filesDir, DIR)
        if (!dir.exists()) dir.mkdirs()
        return File(dir, widgetId.replace(Regex("[^\\w-]"), "_") + ".png")
    }

    /** The real app SDK talks to a parent frame. Feed it the saved state so the
     *  first paint has content, and answer side-effect calls locally. */
    private fun withPreviewStub(html: String, stateJson: String): String {
        // Keep "</script>" (and any markup) inside the JSON from ending our stub.
        val state = (stateJson.takeIf { it.trim().startsWith("{") } ?: "{}").replace("<", "\\u003c")
        val stub = """<script>(function(){
  var state = $state;
  window.addEventListener('message', function(event){
    var message = event.data;
    if (!message || message.type !== 'gitu-widget' || typeof message.id !== 'string') return;
    var payload = message.payload || {}, result = null, error;
    if (message.method === 'state') result = state;
    else if (message.method === 'saveState') { state = Object.assign({}, state, payload); result = state; }
    else if (message.method === 'fetch') result = null;
    else if (message.method === 'resize') result = true;
    else if (message.method === 'agent') result = { staged: true };
    else error = 'Unsupported widget request';
    window.postMessage({ type: 'gitu-widget-result', id: message.id, result: result, error: error }, '*');
  });
})();</script>"""
        val head = Regex("<head(?:\\s[^>]*)?>", RegexOption.IGNORE_CASE).find(html)
        return if (head == null) stub + html else html.substring(0, head.range.last + 1) + stub + html.substring(head.range.last + 1)
    }
}
