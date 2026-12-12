package groot.mobile.feature.artifacts

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import groot.kit.theme.S
import groot.mobile.AppContainer
import groot.mobile.data.api.ArtifactListItem
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.AppCard
import groot.mobile.ui.components.AppIcon
import groot.mobile.ui.components.EmptyState
import groot.mobile.ui.components.LoadableContent
import groot.mobile.ui.components.ScreenScaffold
import groot.mobile.ui.components.relativeTime
import groot.mobile.ui.components.rememberResource

fun artifactIcon(kind: String): ImageVector = when (kind) {
    "markdown" -> AppIcons.File
    "code" -> AppIcons.Code
    "html" -> AppIcons.Globe
    "svg", "image" -> AppIcons.Image
    "mermaid" -> AppIcons.Layers
    else -> AppIcons.File
}

fun artifactLine(item: ArtifactListItem, now: Long): String =
    listOf(item.botName, item.name, "v${item.headSeq}", relativeTime(item.updatedAt, now)).joinToString(" · ")

@Composable
fun ArtifactsRoute(container: AppContainer, onOpen: (ArtifactListItem) -> Unit, onBack: () -> Unit) {
    val resource = rememberResource("artifacts") { container.api.artifacts() }
    ScreenScaffold(title = "Artifacts", onBack = onBack) {
        LoadableContent(resource) { items ->
            if (items.isEmpty()) {
                EmptyState(
                    "No artifacts yet",
                    icon = AppIcons.File,
                    body = "Reports, pages, code and images your bots make show up here.",
                )
            } else {
                val now = System.currentTimeMillis()
                LazyColumn(contentPadding = PaddingValues(S.lg), verticalArrangement = Arrangement.spacedBy(S.sm), modifier = Modifier.fillMaxSize()) {
                    items(items, key = { it.id }) { item ->
                        AppCard(onClick = { onOpen(item) }) {
                            Row(horizontalArrangement = Arrangement.spacedBy(S.sm), verticalAlignment = Alignment.CenterVertically) {
                                AppIcon(artifactIcon(item.kind), null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(item.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Text(artifactLine(item, now), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}
