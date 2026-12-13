package groot.mobile.feature.live

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.api.ChatMessage
import groot.mobile.data.api.MessageRole
import groot.mobile.ui.brand.Accents
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.brand.Dims
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.SecondaryButton
import groot.mobile.ui.components.StatusDot
import tinyagents.vnc.VncView
import java.net.URI

data class LiveBrowserTarget(
    val callId: String,
    val container: AppContainer,
    val botId: String,
    val onOpen: () -> Unit,
)

val LocalLiveBrowser = compositionLocalOf<LiveBrowserTarget?> { null }

private fun browserCall(message: ChatMessage): String? =
    if (message.role == MessageRole.Assistant) message.toolCalls.lastOrNull { it.name.startsWith("browser_") }?.id else null

fun liveBrowserCall(messages: List<ChatMessage>, busy: Boolean): String? {
    var turnsBack = 0
    var replied = false
    var index = messages.lastIndex
    while (index >= 0) {
        val message = messages[index]
        browserCall(message)?.let { return it }
        if (message.role == MessageRole.Assistant) replied = true
        if (message.role == MessageRole.User) {
            val undecided = turnsBack == 0 && (busy || !replied)
            if (!undecided) return null
            turnsBack = 1
            while (index > 0 && messages[index - 1].role == MessageRole.User) index--
        }
        index--
    }
    return null
}

internal fun siteOf(url: String?): String =
    url?.let { runCatching { URI(it).host }.getOrNull()?.ifBlank { null } ?: it } ?: "Browser"

@Composable
fun LiveBrowserSlot(message: ChatMessage) {
    val target = LocalLiveBrowser.current ?: return
    if (message.toolCalls.none { it.id == target.callId }) return
    LiveBrowserCard(target.container, target.botId, target.onOpen)
}

@Composable
private fun LiveBrowserCard(container: AppContainer, botId: String, onOpen: () -> Unit) {
    val viewModel: LiveViewModel = viewModel(
        key = "live-card:browser:$botId",
        factory = viewModelFactory { initializer { LiveViewModel(container, LiveTarget("browser", botId = botId)) } },
    )
    LifecycleStartEffect(viewModel) {
        viewModel.show()
        onStopOrDispose { viewModel.hideSoon() }
    }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val status = state.status ?: return
    if (!status.viewable) return
    val remote = viewModel.vnc.remoteSize
    val live = state.link == LiveLink.Live
    val shape = RoundedCornerShape(Dims.cardRadius)

    Column(
        Modifier
            .fillMaxWidth()
            .padding(vertical = S.xs)
            .clip(shape)
            .border(Dims.hairline, MaterialTheme.colorScheme.outlineVariant, shape)
            .background(MaterialTheme.colorScheme.surfaceContainer),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = S.md, vertical = S.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(S.sm),
        ) {
            AppIcon(AppIcons.Globe, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = Dims.iconSmall)
            Column(Modifier.weight(1f)) {
                Text(siteOf(status.url), style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(S.xs)) {
                    StatusDot(if (live) Accents.success else Accents.warning)
                    Text(
                        if (live) "Live" else linkLabel(status, state.link),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(pipAspect(remote.width, remote.height))
                .background(MaterialTheme.colorScheme.surfaceContainerLowest),
        ) {
            VncView(state = viewModel.vnc, interactive = false, modifier = Modifier.fillMaxSize())
            if (!live) {
                Text(
                    linkLabel(status, state.link),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.align(Alignment.Center),
                )
            }
            Box(Modifier.matchParentSize().clickable(role = Role.Button, onClickLabel = "Open browser", onClick = onOpen))
        }
        Row(
            Modifier.fillMaxWidth().padding(S.sm),
            horizontalArrangement = Arrangement.spacedBy(S.sm, Alignment.End),
        ) {
            SecondaryButton("Open browser", onClick = onOpen)
            if (!state.driving) {
                SecondaryButton("Take control", onClick = {
                    viewModel.setDriver(true)
                    onOpen()
                })
            }
        }
    }
}
