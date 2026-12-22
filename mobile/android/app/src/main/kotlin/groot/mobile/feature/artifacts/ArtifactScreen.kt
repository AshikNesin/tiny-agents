package groot.mobile.feature.artifacts

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Environment
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.api.ArtifactDetail
import groot.mobile.data.api.ArtifactVersion
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.ConfirmDialog
import groot.mobile.ui.components.EmptyState
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.Loadable
import groot.mobile.ui.components.Markdown
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.rememberResource

enum class ArtifactView { Markdown, Text, Image, Page, File }

fun artifactViewOf(detail: ArtifactDetail): ArtifactView = when (detail.kind) {
    "markdown" -> ArtifactView.Markdown
    "html", "svg" -> ArtifactView.Page
    "image" -> ArtifactView.Image
    "file" -> ArtifactView.File
    else -> ArtifactView.Text
}

fun versionLabel(detail: ArtifactDetail, seq: Int): String {
    val version = detail.versions.firstOrNull { it.seq == seq }
    val by = if (version?.byOwner == true) " by you" else ""
    return if (seq == detail.headSeq) "v$seq$by" else "v$seq of ${detail.headSeq}$by"
}

@Composable
fun ArtifactRoute(container: AppContainer, botId: String, artifactId: String, seq: Int?, onBack: () -> Unit) {
    val resource = rememberResource("artifact:$botId:$artifactId") { container.api.artifact(botId, artifactId) }
    val state by resource.state.collectAsStateWithLifecycle()
    val detail = (state as? Loadable.Ready<ArtifactDetail>)?.value
    val shown = seq ?: detail?.headSeq
    val context = LocalContext.current
    ScreenScaffold(
        title = detail?.title ?: "Artifact",
        subtitle = if (detail != null && shown != null) "${detail.name} · ${versionLabel(detail, shown)}" else null,
        onBack = onBack,
        actions = {
            if (detail != null && shown != null && (detail.binary || detail.page)) {
                IconBtn(AppIcons.Download, "Download", onClick = {
                    download(context, container, detail, shown)
                    container.notices.show("Downloading ${detail.name}")
                })
            }
        },
    ) {
        LoadableContent(resource) { loaded -> ArtifactBody(container, loaded, shown ?: loaded.headSeq) }
    }
}

@Composable
private fun ArtifactBody(container: AppContainer, detail: ArtifactDetail, seq: Int) {
    when (artifactViewOf(detail)) {
        ArtifactView.Page -> {
            val (url, headers) = remember(detail.id, seq) { container.api.artifactRawRequest(detail.botId, detail.id, seq) }
            ArtifactPage(url, headers)
        }
        ArtifactView.Image -> {
            var attempt by remember { mutableIntStateOf(0) }
            val picture by produceState<Loadable<Bitmap>>(Loadable.Loading, detail.id, seq, attempt) {
                value = Loadable.Loading
                value = container.images.artifact(detail.botId, detail.id, seq)?.let { Loadable.Ready(it) } ?: Loadable.Failed("The picture did not arrive.")
            }
            LoadableContent(picture, onRetry = { attempt++ }) { image ->
                Image(
                    bitmap = image.asImageBitmap(),
                    contentDescription = detail.title,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize().padding(S.lg),
                )
            }
        }
        ArtifactView.File -> EmptyState(
            detail.name,
            icon = AppIcons.File,
            body = "This file can't be previewed here. Download it to open it in another app.",
        )
        ArtifactView.Markdown, ArtifactView.Text -> {
            var attempt by remember { mutableIntStateOf(0) }
            val version by produceState<Loadable<ArtifactVersion>>(Loadable.Loading, detail.id, seq, attempt) {
                value = Loadable.Loading
                value = try {
                    Loadable.Ready(container.api.artifactVersion(detail.botId, detail.id, seq))
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Loadable.Failed(e.message ?: "Could not load this version.")
                }
            }
            LoadableContent(version, onRetry = { attempt++ }) { loaded ->
                if (artifactViewOf(detail) == ArtifactView.Markdown) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(S.lg)) {
                        Markdown(loaded.content)
                    }
                } else {
                    SelectionContainer {
                        Text(
                            loaded.content,
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .horizontalScroll(rememberScrollState())
                                .padding(S.lg),
                        )
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun ArtifactPage(url: String, headers: Map<String, String>) {
    val context = LocalContext.current
    var leaving by remember { mutableStateOf<String?>(null) }
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { viewContext ->
            WebView(viewContext).apply {
                settings.javaScriptEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.domStorageEnabled = false
                settings.javaScriptCanOpenWindowsAutomatically = false
                settings.setSupportMultipleWindows(false)
                settings.setGeolocationEnabled(false)
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        if (request.isForMainFrame) leaving = request.url.toString()
                        return true
                    }
                }
                loadUrl(url, headers)
            }
        },
        onRelease = { it.destroy() },
    )
    leaving?.let { link ->
        ConfirmDialog(
            title = "Open this link?",
            text = link,
            confirmLabel = "Open in browser",
            onConfirm = {
                leaving = null
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, link.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            },
            onDismiss = { leaving = null },
        )
    }
}

private fun download(context: Context, container: AppContainer, detail: ArtifactDetail, seq: Int) {
    val (url, headers) = container.api.artifactRawRequest(detail.botId, detail.id, seq)
    val request = DownloadManager.Request(url.toUri())
        .setTitle(detail.name)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, detail.name)
    for ((name, value) in headers) request.addRequestHeader(name, value)
    context.getSystemService(DownloadManager::class.java)?.enqueue(request)
}
